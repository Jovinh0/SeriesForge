"""Data models for a synthetic five-game Fearless Draft series."""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass, field
from typing import Any


ROLES = ("Top", "Jungle", "Mid", "Bot", "Support")
DEFAULT_TEAMS = ("Blue", "Red")
BEST_OF_FIVE_GAMES = 5


@dataclass(frozen=True)
class ChampionOption:
    """A champion in a player's editable pool."""

    champion: str
    confidence: float = 0.5
    style: str = "balanced"

    def __post_init__(self) -> None:
        if not self.champion.strip():
            raise ValueError("Champion name cannot be empty.")
        if not 0.0 <= self.confidence <= 1.0:
            raise ValueError("Confidence must be between 0.0 and 1.0.")


@dataclass
class PlayerPool:
    """One player's role-specific champion pool."""

    player: str
    role: str
    champions: list[ChampionOption] = field(default_factory=list)

    def __post_init__(self) -> None:
        if self.role not in ROLES:
            raise ValueError(f"Unknown role: {self.role}.")
        names = [option.champion for option in self.champions]
        if len(names) != len(set(names)):
            raise ValueError(f"Champion pool for {self.role} contains duplicates.")

    def set_confidence(self, champion: str, confidence: float) -> None:
        """Update one option while retaining its style and pool position."""
        for index, option in enumerate(self.champions):
            if option.champion == champion:
                self.champions[index] = ChampionOption(
                    champion=option.champion,
                    confidence=confidence,
                    style=option.style,
                )
                return
        raise KeyError(f"{champion} is not in the {self.role} pool for {self.player}.")


@dataclass
class GameState:
    """Picks and bans for one game; bans are intentionally game-local."""

    picks: dict[str, dict[str, str]] = field(default_factory=dict)
    bans: dict[str, list[str]] = field(default_factory=dict)


@dataclass(frozen=True)
class PickHistoryEntry:
    game: int
    team: str
    role: str
    champion: str
    replaced: str | None = None


@dataclass
class DraftPlan:
    """An independently editable series branch and its branch-specific history."""

    name: str
    state: SeriesState
    history: list[PickHistoryEntry] = field(default_factory=list)


@dataclass
class PlanComparison:
    plan_a: DraftPlan
    plan_b: DraftPlan


@dataclass
class SeriesState:
    """A best-of-five with separate picks, bans, and player pools per team."""

    teams: tuple[str, str] = DEFAULT_TEAMS
    games: list[GameState] = field(
        default_factory=lambda: [GameState() for _ in range(BEST_OF_FIVE_GAMES)]
    )
    pools: dict[str, dict[str, PlayerPool]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if len(self.teams) != 2 or self.teams[0] == self.teams[1]:
            raise ValueError("A series must have exactly two distinct teams.")
        if len(self.games) != BEST_OF_FIVE_GAMES:
            raise ValueError("A best-of-five series must contain exactly five games.")
        for game in self.games:
            for team in self.teams:
                game.picks.setdefault(team, {})
                game.bans.setdefault(team, [])
        for team in self.teams:
            team_pools = self.pools.setdefault(team, {})
            for role, player_pool in team_pools.items():
                if role not in ROLES or player_pool.role != role:
                    raise ValueError(f"Pool role mismatch for {team}: {role}.")

    def clone(self) -> SeriesState:
        """Return a deep copy suitable for an isolated what-if branch."""
        return deepcopy(self)

    def pool_for(self, team: str, role: str) -> PlayerPool | None:
        return self.pools.get(team, {}).get(role)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> SeriesState:
        """Build a series from the repository's plain JSON fixture format."""
        teams = tuple(data.get("teams", DEFAULT_TEAMS))
        games: list[GameState] = []
        for item in data.get("games", [{} for _ in range(BEST_OF_FIVE_GAMES)]):
            games.append(
                GameState(
                    picks={
                        team: dict(role_picks)
                        for team, role_picks in item.get("picks", {}).items()
                    },
                    bans={team: list(champions) for team, champions in item.get("bans", {}).items()},
                )
            )

        pools: dict[str, dict[str, PlayerPool]] = {}
        for team, team_pools in data.get("pools", {}).items():
            pools[team] = {}
            for role, pool_data in team_pools.items():
                champions = [
                    ChampionOption(**option) if isinstance(option, dict) else ChampionOption(champion=option)
                    for option in pool_data.get("champions", [])
                ]
                pools[team][role] = PlayerPool(
                    player=pool_data.get("player", f"{team} {role}"),
                    role=role,
                    champions=champions,
                )
        return cls(teams=teams, games=games, pools=pools)