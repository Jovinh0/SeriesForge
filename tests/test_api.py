import json
from copy import deepcopy
from pathlib import Path

from fastapi.testclient import TestClient

from seriesforge.api import app


SAMPLE_PATH = Path(__file__).parents[1] / "data" / "sample_series.json"
with SAMPLE_PATH.open(encoding="utf-8") as sample_file:
    SAMPLE_SERIES = json.load(sample_file)

client = TestClient(app)


def test_health_returns_ok():
    response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_sample_returns_synthetic_bo5_and_player_pools():
    response = client.get("/api/sample")
    sample = response.json()

    assert response.status_code == 200
    assert sample["synthetic"] is True
    assert len(sample["games"]) == 5
    assert set(sample["pools"]) == {"Northstar", "Southstar"}
    assert "Aegis Warden" in {
        option["champion"] for option in sample["pools"]["Northstar"]["Jungle"]["champions"]
    }
    assert "Aegis Warden" in {
        option["champion"] for option in sample["pools"]["Northstar"]["Top"]["champions"]
    }


def test_sample_baseline_has_five_distinct_assignments_for_both_late_games():
    response = client.post("/api/evaluate", json={"plan_a": SAMPLE_SERIES, "plan_b": SAMPLE_SERIES})
    result = response.json()

    assert response.status_code == 200
    for branch in ("plan_a", "plan_b"):
        for game_number in ("4", "5"):
            for team_result in result[branch]["games"][game_number]["teams"].values():
                assert team_result["viable"] is True
                assert len(team_result["assignments"]) == 5
                assert len(set(team_result["assignments"].values())) == 5


def test_evaluate_flex_pick_conflict_preset_keeps_plan_b_viable():
    plan_a = deepcopy(SAMPLE_SERIES)
    plan_b = deepcopy(SAMPLE_SERIES)
    for plan in (plan_a, plan_b):
        plan["games"][0]["picks"]["Northstar"] = {"Top": "Ironbark", "Jungle": "Mossrunner"}
        plan["games"][3]["bans"]["Northstar"] = ["Cloudstep"]
    plan_a["games"][3]["bans"]["Northstar"].append("Glasswing")

    for role, champion in (("Top", "Ironbark"), ("Jungle", "Mossrunner")):
        response = client.post(
            "/api/validate-pick",
            json={"series": plan_a, "game_number": 1, "team": "Northstar", "role": role, "champion": champion},
        )
        assert response.status_code == 200
        assert response.json()["allowed"] is True

    response = client.post("/api/evaluate", json={"plan_a": plan_a, "plan_b": plan_b})
    result = response.json()
    conflict = result["plan_a"]["games"]["4"]["teams"]["Northstar"]

    assert response.status_code == 200
    assert conflict["viable"] is False
    assert conflict["options"]["Top"] == ["Aegis Warden"]
    assert conflict["options"]["Jungle"] == ["Aegis Warden"]
    assert conflict["role_conflict"].startswith("Role conflict:")
    assert "1 champion remains" in conflict["role_conflict"]
    assert "cannot fill two roles" in conflict["role_conflict"]
    assert conflict["assignments"] == {}
    plan_b_game_four = result["plan_b"]["games"]["4"]["teams"]["Northstar"]
    assert plan_b_game_four["viable"] is True
    assert len(set(plan_b_game_four["assignments"].values())) == 5
    for branch in ("plan_a", "plan_b"):
        assert result[branch]["games"]["5"]["teams"]["Northstar"]["viable"] is True


def test_evaluate_returns_both_branches_and_edited_confidence_scores():
    plan_a = deepcopy(SAMPLE_SERIES)
    plan_b = deepcopy(SAMPLE_SERIES)
    plan_a["pools"]["Northstar"]["Top"]["champions"][0]["confidence"] = 0.95
    plan_a["games"][0]["picks"] = {"Northstar": {"Top": "Ironbark"}}

    response = client.post("/api/evaluate", json={"plan_a": plan_a, "plan_b": plan_b})
    result = response.json()

    assert response.status_code == 200
    assert result["plan_a"]["games"]["4"]["teams"]["Northstar"]["viable"] is True
    assert "Ironbark" not in result["plan_a"]["games"]["4"]["teams"]["Northstar"]["options"]["Top"]
    assert result["plan_a"]["games"]["4"]["fearless_blocks"] == [
        {"champion": "Ironbark", "picked_in_game": 1, "picked_by": "Northstar", "role": "Top"}
    ]
    assert result["plan_a"]["pool_scores"]["Northstar"]["Top"][0]["score"] == 95.0
    assert result["plan_b"]["pool_scores"]["Northstar"]["Top"][0]["score"] == 91.0
    assert result["plan_a"]["first_blocking_reason"] is None
    assert set(result["plan_a"]["games"]) == {"4", "5"}


def test_evaluate_reports_first_blocker_and_role_conflict():
    plan_a = deepcopy(SAMPLE_SERIES)
    plan_b = deepcopy(SAMPLE_SERIES)
    plan_a["pools"]["Northstar"]["Top"]["champions"] = [
        {"champion": "Shared", "confidence": 0.8}
    ]
    plan_a["pools"]["Northstar"]["Jungle"]["champions"] = [
        {"champion": "Shared", "confidence": 0.8}
    ]

    response = client.post("/api/evaluate", json={"plan_a": plan_a, "plan_b": plan_b})
    plan_result = response.json()["plan_a"]
    game_four_team = plan_result["games"]["4"]["teams"]["Northstar"]

    assert response.status_code == 200
    assert not game_four_team["viable"]
    assert game_four_team["role_conflict"].startswith("Role conflict:")
    assert plan_result["first_blocking_location"] == {
        "game": 4,
        "team": "Northstar",
        "reason": game_four_team["first_blocking_reason"],
    }


def test_validate_pick_reports_game_one_to_game_four_fearless_block_for_both_teams():
    series = deepcopy(SAMPLE_SERIES)
    series["games"][0]["picks"] = {"Northstar": {"Top": "Ironbark"}}
    series["pools"]["Southstar"]["Top"]["champions"].append(
        {"champion": "Ironbark", "confidence": 0.75}
    )

    response = client.post(
        "/api/validate-pick",
        json={
            "series": series,
            "game_number": 4,
            "team": "Southstar",
            "role": "Top",
            "champion": "Ironbark",
        },
    )

    assert response.status_code == 200
    assert response.json()["allowed"] is False
    assert "Fearless block" in response.json()["explanation"]
    assert "both teams" in response.json()["explanation"]


def test_validate_pick_allows_a_champion_when_its_earlier_game_ban_does_not_carry():
    series = deepcopy(SAMPLE_SERIES)
    series["games"][0]["bans"] = {"Northstar": ["Ironbark"]}

    response = client.post(
        "/api/validate-pick",
        json={
            "series": series,
            "game_number": 2,
            "team": "Northstar",
            "role": "Top",
            "champion": "Ironbark",
        },
    )

    assert response.status_code == 200
    assert response.json()["allowed"] is True
    assert "legal pick" in response.json()["explanation"]


def test_api_enables_cors_for_both_vite_origins():
    for origin in ("http://localhost:5173", "http://127.0.0.1:5173"):
        response = client.get("/api/health", headers={"Origin": origin})

        assert response.headers["access-control-allow-origin"] == origin


def test_evaluate_rejects_malformed_series():
    response = client.post(
        "/api/evaluate",
        json={"plan_a": {}, "plan_b": SAMPLE_SERIES},
    )

    assert response.status_code == 422