"""Local HTTP API for the synthetic SeriesForge Fearless Draft engine."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .engine import analyze_viability, derived_pick_score, validate_pick
from .models import ROLES, SeriesState


SAMPLE_PATH = Path(__file__).resolve().parents[1] / "data" / "sample_series.json"
allowed_origins = ["http://localhost:5173", "http://127.0.0.1:5173"]
allowed_origins.extend(
    origin.strip().rstrip("/")
    for origin in os.getenv("ALLOWED_ORIGINS", "").split(",")
    if origin.strip().rstrip("/")
)

app = FastAPI(title="SeriesForge API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class EvaluateRequest(BaseModel):
    plan_a: dict[str, Any]
    plan_b: dict[str, Any]


class ValidatePickRequest(BaseModel):
    series: dict[str, Any]
    game_number: int = Field(ge=1, le=5)
    team: str
    role: str
    champion: str = Field(min_length=1)


def _series_from_payload(payload: dict[str, Any]) -> SeriesState:
    missing = {"teams", "games", "pools"} - payload.keys()
    if missing:
        raise HTTPException(
            status_code=422,
            detail=f"Series data is missing required fields: {', '.join(sorted(missing))}.",
        )
    try:
        return SeriesState.from_dict(payload)
    except (AttributeError, KeyError, TypeError, ValueError) as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


def _fearless_blocks(series: SeriesState, game_number: int) -> list[dict[str, Any]]:
    blocks: list[dict[str, Any]] = []
    seen: set[str] = set()
    for earlier_game_number, game in enumerate(series.games[: game_number - 1], start=1):
        for team in series.teams:
            for role, champion in game.picks.get(team, {}).items():
                if champion not in seen:
                    blocks.append(
                        {
                            "champion": champion,
                            "picked_in_game": earlier_game_number,
                            "picked_by": team,
                            "role": role,
                        }
                    )
                    seen.add(champion)
    return blocks


def _pool_scores(series: SeriesState) -> dict[str, dict[str, list[dict[str, Any]]]]:
    scores: dict[str, dict[str, list[dict[str, Any]]]] = {}
    for team in series.teams:
        scores[team] = {}
        for role in ROLES:
            pool = series.pool_for(team, role)
            if pool is None:
                continue
            scores[team][role] = [
                {
                    "champion": option.champion,
                    "confidence": option.confidence,
                    "score": derived_pick_score(series, team, role, option.champion),
                }
                for option in pool.champions
            ]
    return scores


def _evaluate_branch(name: str, series: SeriesState) -> dict[str, Any]:
    games: dict[str, Any] = {}
    first_blocking_location: dict[str, Any] | None = None
    for game_number in (4, 5):
        team_results: dict[str, Any] = {}
        for team in series.teams:
            result = analyze_viability(series, game_number, team)
            reason = result.first_blocking_reason
            team_results[team] = {
                "viable": result.viable,
                "options": {role: list(options) for role, options in result.options.items()},
                "assignments": result.assignments,
                "first_blocking_reason": reason,
                "role_conflict": reason if reason and reason.startswith("Role conflict:") else None,
            }
            if not result.viable and first_blocking_location is None:
                first_blocking_location = {
                    "game": game_number,
                    "team": team,
                    "reason": reason,
                }
        games[str(game_number)] = {
            "teams": team_results,
            "fearless_blocks": _fearless_blocks(series, game_number),
        }

    return {
        "name": name,
        "games": games,
        "first_blocking_reason": (
            first_blocking_location["reason"] if first_blocking_location else None
        ),
        "first_blocking_location": first_blocking_location,
        "pool_scores": _pool_scores(series),
    }


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/sample")
def sample() -> dict[str, Any]:
    with SAMPLE_PATH.open(encoding="utf-8") as sample_file:
        return json.load(sample_file)


@app.post("/api/evaluate")
def evaluate(request: EvaluateRequest) -> dict[str, Any]:
    plan_a = _series_from_payload(request.plan_a)
    plan_b = _series_from_payload(request.plan_b)
    if plan_a.teams != plan_b.teams:
        raise HTTPException(status_code=422, detail="Plan A and Plan B must use the same teams.")
    return {
        "plan_a": _evaluate_branch("Plan A", plan_a),
        "plan_b": _evaluate_branch("Plan B", plan_b),
    }


@app.post("/api/validate-pick")
def validate_pick_endpoint(request: ValidatePickRequest) -> dict[str, Any]:
    series = _series_from_payload(request.series)
    result = validate_pick(
        series,
        request.game_number,
        request.team,
        request.role,
        request.champion,
    )
    explanation = result.reason or (
        f"{request.champion} is a legal pick for {request.team} {request.role} "
        f"in Game {request.game_number}."
    )
    return {
        "allowed": result.allowed,
        "reason": result.reason,
        "explanation": explanation,
    }