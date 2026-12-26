"""Legality, viability, scoring, and branch operations for Fearless Draft."""

from __future__ import annotations

from dataclasses import dataclass
from itertools import combinations

from .models import (
    ROLES,
    ChampionOption,
    DraftPlan,
    PickHistoryEntry,
    PlanComparison,
    SeriesState,
)


@dataclass(frozen=True)
class PickValidation:
    allowed: bool
    reason: str | None = None


@dataclass(frozen=True)
class ViabilityResult:
    team: str
    game: int
    viable: bool
    options: dict[str, tuple[str, ...]]
    assignments: dict[str, str]
    first_blocking_reason: str | None = None


def _game_index(series: SeriesState, game_number: int) -> int:
    if not 1 <= game_number <= len(series.games):
        raise ValueError("Game number must be between 1 and 5.")
    return game_number - 1


def _check_pick(
    series: SeriesState,
    game_number: int,
    team: str,
    role: str,
    champion: str,
    *,
    check_pool: bool = True,
) -> PickValidation:
    game_index = _game_index(series, game_number)
    if team not in series.teams:
        return PickValidation(False, f"Unknown team: {team}.")
    if role not in ROLES:
        return PickValidation(False, f"Unknown role: {role}.")

    if check_pool:
        pool = series.pool_for(team, role)
        if pool is None:
            return PickValidation(False, f"No player pool is configured for {team} {role}.")
        if champion not in {option.champion for option in pool.champions}:
            return PickValidation(False, f"{champion} is not in {team}'s {role} pool.")

    earlier_picks = {
        picked_champion
        for game in series.games[:game_index]
        for team_picks in game.picks.values()
        for picked_champion in team_picks.values()
    }
    if champion in earlier_picks:
        return PickValidation(
            False,
            f"Fearless block: {champion} was picked in an earlier game and is unavailable to both teams in Game {game_number}.",
        )

    game = series.games[game_index]
    current_bans = {banned for team_bans in game.bans.values() for banned in team_bans}
    if champion in current_bans:
        return PickValidation(
            False,
            f"{champion} is banned in Game {game_number}; bans do not carry over from earlier games.",
        )

    for picked_team, team_picks in game.picks.items():
        for picked_role, picked_champion in team_picks.items():
            if (picked_team, picked_role) != (team, role) and picked_champion == champion:
                return PickValidation(
                    False,
                    f"{champion} is already picked for {picked_team} {picked_role} in Game {game_number}.",
                )
    return PickValidation(True)


def validate_pick(
    series: SeriesState,
    game_number: int,
    team: str,
    role: str,
    champion: str,
) -> PickValidation:
    """Check a pick against the player's pool, Fearless locks, bans, and picks."""
    return _check_pick(series, game_number, team, role, champion)


def _legal_options(
    series: SeriesState,
    game_number: int,
    team: str,
    role: str,
) -> tuple[list[ChampionOption], str | None]:
    pool = series.pool_for(team, role)
    if pool is None:
        return [], f"No player pool is configured for {team} {role}."
    if not pool.champions:
        return [], f"The {team} {role} pool has no champions configured."

    current_pick = series.games[_game_index(series, game_number)].picks.get(team, {}).get(role)
    candidates = (
        [option for option in pool.champions if option.champion == current_pick]
        if current_pick is not None
        else pool.champions
    )
    available: list[ChampionOption] = []
    first_reason: str | None = None
    for option in candidates:
        validation = _check_pick(series, game_number, team, role, option.champion)
        if validation.allowed:
            available.append(option)
        elif first_reason is None:
            first_reason = validation.reason
    return available, first_reason


def available_options(
    series: SeriesState,
    game_number: int,
    team: str,
    role: str,
) -> tuple[ChampionOption, ...]:
    """Return that role's legal pool options in the pool's original order."""
    return tuple(_legal_options(series, game_number, team, role)[0])


def _find_assignment(options: dict[str, list[str]]) -> dict[str, str] | None:
    assignment: dict[str, str] = {}
    used: set[str] = set()

    def assign(remaining_roles: list[str]) -> bool:
        if not remaining_roles:
            return True
        role = min(remaining_roles, key=lambda item: (len(options[item]), ROLES.index(item)))
        for champion in options[role]:
            if champion in used:
                continue
            used.add(champion)
            assignment[role] = champion
            if assign([other for other in remaining_roles if other != role]):
                return True
            del assignment[role]
            used.remove(champion)
        return False

    if assign(list(ROLES)):
        return {role: assignment[role] for role in ROLES}
    return None


def _role_conflict_reason(options: dict[str, list[str]]) -> str:
    for size in range(2, len(ROLES) + 1):
        for roles in combinations(ROLES, size):
            champions = {champion for role in roles for champion in options[role]}
            if len(champions) < len(roles):
                role_names = ", ".join(roles)
                champion_names = ", ".join(sorted(champions)) or "none"
                remaining = (
                    "1 champion remains"
                    if len(champions) == 1
                    else f"{len(champions)} champions remain"
                )
                return (
                    f"Role conflict: {role_names} need {len(roles)} distinct champions, "
                    f"but only {remaining} ({champion_names}); a champion cannot fill two roles."
                )
    return "Role conflict: the remaining role pools cannot be assigned distinct champions."


def analyze_viability(series: SeriesState, game_number: int, team: str) -> ViabilityResult:
    """Check whether a team can fill all five roles with distinct legal champions."""
    _game_index(series, game_number)
    if team not in series.teams:
        raise ValueError(f"Unknown team: {team}.")

    role_options: dict[str, list[str]] = {}
    first_blocking_reason: str | None = None
    for role in ROLES:
        available, reason = _legal_options(series, game_number, team, role)
        role_options[role] = [option.champion for option in available]
        if not available and first_blocking_reason is None:
            first_blocking_reason = reason or f"No legal champions remain for {team} {role}."

    rendered_options = {role: tuple(role_options[role]) for role in ROLES}
    if first_blocking_reason is not None:
        return ViabilityResult(team, game_number, False, rendered_options, {}, first_blocking_reason)

    assignment = _find_assignment(role_options)
    if assignment is None:
        return ViabilityResult(
            team,
            game_number,
            False,
            rendered_options,
            {},
            _role_conflict_reason(role_options),
        )
    return ViabilityResult(team, game_number, True, rendered_options, assignment)


def explain_game_viability(series: SeriesState, game_number: int, team: str) -> str:
    """Return a concise human-readable viability summary with its first blocker."""
    result = analyze_viability(series, game_number, team)
    if result.viable:
        return f"Game {game_number} is viable for {team}: five distinct legal champions can fill all roles."
    return f"Game {game_number} is not viable for {team}. {result.first_blocking_reason}"


def create_comparable_plans(
    series: SeriesState,
    game_number: int,
    team: str,
    role: str,
    pick_a: str,
    pick_b: str,
) -> PlanComparison:
    """Create independent plans that differ only by a selected pick."""
    game_index = _game_index(series, game_number)
    if team not in series.teams or role not in ROLES:
        raise ValueError("A plan pick must use a known team and role.")

    plans: list[DraftPlan] = []
    for name, champion in (("Plan A", pick_a), ("Plan B", pick_b)):
        branch = series.clone()
        picks = branch.games[game_index].picks[team]
        replaced = picks.pop(role, None)
        validation = validate_pick(branch, game_number, team, role, champion)
        if not validation.allowed:
            raise ValueError(validation.reason)
        picks[role] = champion
        plans.append(
            DraftPlan(
                name=name,
                state=branch,
                history=[PickHistoryEntry(game_number, team, role, champion, replaced)],
            )
        )
    return PlanComparison(plan_a=plans[0], plan_b=plans[1])


def derived_pick_score(series: SeriesState, team: str, role: str, champion: str) -> float:
    """Expose confidence as a 0–100 derived score, without storing a score."""
    pool = series.pool_for(team, role)
    if pool is None:
        raise KeyError(f"No player pool is configured for {team} {role}.")
    for option in pool.champions:
        if option.champion == champion:
            return round(option.confidence * 100.0, 2)
    raise KeyError(f"{champion} is not in the {team} {role} pool.")


def edit_pool_confidence(
    plan: DraftPlan,
    team: str,
    role: str,
    champion: str,
    confidence: float,
) -> float:
    """Edit one branch's pool confidence and return its newly derived score."""
    pool = plan.state.pool_for(team, role)
    if pool is None:
        raise KeyError(f"No player pool is configured for {team} {role}.")
    pool.set_confidence(champion, confidence)
    return derived_pick_score(plan.state, team, role, champion)