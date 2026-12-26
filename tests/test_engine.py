import json
from pathlib import Path

import pytest

from seriesforge.engine import (
    analyze_viability,
    available_options,
    create_comparable_plans,
    derived_pick_score,
    edit_pool_confidence,
    explain_game_viability,
    validate_pick,
)
from seriesforge.models import ChampionOption, PlayerPool, SeriesState


def make_series(top_blue=None, jungle_blue=None, blue_other=None, red_top=None):
    blue_pools = {
        "Top": PlayerPool("Blue Top", "Top", top_blue or [ChampionOption("Top A"), ChampionOption("Top B")]),
        "Jungle": PlayerPool("Blue Jungle", "Jungle", jungle_blue or [ChampionOption("Jungle A"), ChampionOption("Jungle B")]),
        "Mid": PlayerPool("Blue Mid", "Mid", [ChampionOption("Mid A"), ChampionOption("Mid B")]),
        "Bot": PlayerPool("Blue Bot", "Bot", [ChampionOption("Bot A"), ChampionOption("Bot B")]),
        "Support": PlayerPool("Blue Support", "Support", [ChampionOption("Support A"), ChampionOption("Support B")]),
    }
    if blue_other:
        blue_pools.update(blue_other)
    red_pools = {
        "Top": PlayerPool("Red Top", "Top", red_top or [ChampionOption("Red Top A"), ChampionOption("Red Top B")]),
        "Jungle": PlayerPool("Red Jungle", "Jungle", [ChampionOption("Red Jungle A"), ChampionOption("Red Jungle B")]),
        "Mid": PlayerPool("Red Mid", "Mid", [ChampionOption("Red Mid A"), ChampionOption("Red Mid B")]),
        "Bot": PlayerPool("Red Bot", "Bot", [ChampionOption("Red Bot A"), ChampionOption("Red Bot B")]),
        "Support": PlayerPool("Red Support", "Support", [ChampionOption("Red Support A"), ChampionOption("Red Support B")]),
    }
    return SeriesState(pools={"Blue": blue_pools, "Red": red_pools})


def test_game_one_pick_is_fearless_blocked_for_both_teams_in_game_four():
    series = make_series(
        top_blue=[ChampionOption("Ironbark"), ChampionOption("Top B")],
        red_top=[ChampionOption("Ironbark"), ChampionOption("Red Top B")],
    )
    series.games[0].picks["Blue"]["Top"] = "Ironbark"

    blue_result = validate_pick(series, 4, "Blue", "Top", "Ironbark")
    red_result = validate_pick(series, 4, "Red", "Top", "Ironbark")
    assert not blue_result.allowed
    assert not red_result.allowed
    assert "picked in an earlier game" in blue_result.reason
    assert "both teams" in red_result.reason
    assert "Ironbark" not in {option.champion for option in available_options(series, 4, "Red", "Top")}


def test_game_one_ban_does_not_block_game_two_pick():
    series = make_series(
        top_blue=[ChampionOption("Ironbark"), ChampionOption("Top B")],
        red_top=[ChampionOption("Ironbark"), ChampionOption("Red Top B")],
    )
    series.games[0].bans["Blue"].append("Ironbark")

    result = validate_pick(series, 2, "Red", "Top", "Ironbark")
    assert result.allowed


def test_one_champion_cannot_fill_two_roles_and_reports_conflict():
    series = make_series(
        top_blue=[ChampionOption("Shared")],
        jungle_blue=[ChampionOption("Shared")],
    )

    result = analyze_viability(series, 4, "Blue")
    assert not result.viable
    assert "Role conflict" in result.first_blocking_reason
    assert "Top, Jungle" in result.first_blocking_reason
    assert "cannot fill two roles" in result.first_blocking_reason


def test_confidence_edit_changes_derived_score_without_losing_branch_history():
    series = make_series(
        top_blue=[ChampionOption("Ironbark", 0.50, "frontline"), ChampionOption("Top B", 0.70)],
    )
    plans = create_comparable_plans(series, 1, "Blue", "Top", "Ironbark", "Top B")
    prior_history = list(plans.plan_a.history)
    prior_b_picks = dict(plans.plan_b.state.games[0].picks["Blue"])

    assert derived_pick_score(plans.plan_a.state, "Blue", "Top", "Ironbark") == 50.0
    new_score = edit_pool_confidence(plans.plan_a, "Blue", "Top", "Ironbark", 0.95)

    assert new_score == 95.0
    assert plans.plan_a.history == prior_history
    assert plans.plan_a.state.games[0].picks["Blue"]["Top"] == "Ironbark"
    assert plans.plan_b.state.games[0].picks["Blue"] == prior_b_picks
    assert derived_pick_score(plans.plan_b.state, "Blue", "Top", "Ironbark") == 50.0
    assert derived_pick_score(series, "Blue", "Top", "Ironbark") == 50.0


def test_plan_branches_are_independent_and_viability_is_distinct_assignment():
    series = make_series()
    plans = create_comparable_plans(series, 1, "Blue", "Top", "Top A", "Top B")
    plans.plan_a.state.games[0].bans["Blue"].append("Mid A")

    assert "Mid A" not in plans.plan_b.state.games[0].bans["Blue"]
    assert "Top" not in series.games[0].picks["Blue"]
    assert analyze_viability(plans.plan_b.state, 1, "Blue").viable


def test_sample_fixture_is_synthetic_and_loads_five_role_pools():
    fixture_path = Path(__file__).parents[1] / "data" / "sample_series.json"
    data = json.loads(fixture_path.read_text(encoding="utf-8"))
    series = SeriesState.from_dict(data)

    assert data["synthetic"] is True
    assert len(series.games) == 5
    assert set(series.pools["Northstar"]) == {"Top", "Jungle", "Mid", "Bot", "Support"}
    assert "Aegis Warden" in {option.champion for option in series.pool_for("Northstar", "Jungle").champions}


def test_sample_flex_option_keeps_baseline_late_games_viable_with_distinct_assignments():
    fixture_path = Path(__file__).parents[1] / "data" / "sample_series.json"
    series = SeriesState.from_dict(json.loads(fixture_path.read_text(encoding="utf-8")))
    top = {option.champion for option in series.pool_for("Northstar", "Top").champions}
    jungle = {option.champion for option in series.pool_for("Northstar", "Jungle").champions}

    assert "Aegis Warden" in top & jungle
    for game_number in (4, 5):
        result = analyze_viability(series, game_number, "Northstar")
        assert result.viable
        assert len(result.assignments) == 5
        assert len(set(result.assignments.values())) == 5


def test_sample_flex_picks_and_bans_create_real_conflict_without_double_assignment():
    fixture_path = Path(__file__).parents[1] / "data" / "sample_series.json"
    series = SeriesState.from_dict(json.loads(fixture_path.read_text(encoding="utf-8")))
    series.games[0].picks["Northstar"] = {"Top": "Ironbark", "Jungle": "Mossrunner"}
    plan_b = series.clone()
    series.games[3].bans["Northstar"].extend(["Cloudstep", "Glasswing"])
    plan_b.games[3].bans["Northstar"].append("Cloudstep")

    plan_a_result = analyze_viability(series, 4, "Northstar")
    plan_b_result = analyze_viability(plan_b, 4, "Northstar")

    assert not plan_a_result.viable
    assert plan_a_result.options["Top"] == ("Aegis Warden",)
    assert plan_a_result.options["Jungle"] == ("Aegis Warden",)
    assert plan_a_result.assignments == {}
    assert "1 champion remains" in plan_a_result.first_blocking_reason
    assert plan_b_result.viable
    assert len(set(plan_b_result.assignments.values())) == 5


@pytest.mark.parametrize("game_number", [4, 5])
def test_late_game_explanation_names_first_fearless_block(game_number):
    series = make_series(top_blue=[ChampionOption("Ironbark")])
    series.games[0].picks["Red"]["Top"] = "Ironbark"

    explanation = explain_game_viability(series, game_number, "Blue")
    assert explanation.startswith(f"Game {game_number} is not viable for Blue.")
    assert "Fearless block" in explanation
    assert "unavailable to both teams" in explanation