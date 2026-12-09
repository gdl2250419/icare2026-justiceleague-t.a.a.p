"""Decision guidance (risk/decision.py): every rule is a stated threshold on the published model outputs."""
import json

import jsonschema
import pytest

from risk import decision


@pytest.fixture(scope="module")
def guide():
    return decision.build()


def test_matches_its_schema_and_the_written_file(guide):
    jsonschema.validate(guide, decision.schema())
    written = json.loads((decision.OUT / "guide.json").read_text(encoding="utf-8"))
    assert written["regions"] == guide["regions"], "data/ui/decision/guide.json is stale: run python -m risk.decision"


def test_tiers_follow_the_priority_class(guide):
    tier = {"High Priority": "act-first", "Moderate Priority": "plan", "Lower Priority": "maintain", "Unclassified": "data-gap"}
    for r in guide["regions"]:
        assert r["tier"]["id"] == tier[r["priority_classification"]]
    top = [r["region_short"] for r in guide["regions"][:2]]
    assert top == ["Region V", "Region VIII"]


def test_every_action_has_a_driver_that_reaches_the_threshold(guide):
    agencies = {a["id"] for a in guide["agencies"]}
    for r in guide["regions"]:
        assert r["actions"], r["region_short"]
        for a in r["actions"]:
            assert set(a["agencies"]) <= agencies
            if a["driver_score"] is not None:
                assert a["driver_score"] >= decision.DRIVER
        scores = [a["driver_score"] for a in r["actions"] if a["driver_score"] is not None]
        assert scores == sorted(scores, reverse=True), "strongest driver first"


def test_unscored_region_only_gets_the_data_action(guide):
    nir = [r for r in guide["regions"] if r["priority_classification"] == "Unclassified"]
    assert nir and all([a["id"] for a in r["actions"]] == ["data"] for r in nir)
    assert all(r["confidence"]["level"] == "Not rated" for r in nir)


def test_vulnerability_watch_is_only_for_lower_priority_regions(guide):
    watched = [r for r in guide["regions"] if r["vulnerability_watch"]]
    assert watched, "BARMM and Zamboanga Peninsula should be flagged (finding 3)"
    for r in watched:
        assert r["priority_classification"] == "Lower Priority"
        assert any(d["factor_id"] == "C" and d["score"] >= decision.WATCH for d in r["drivers"])


def test_funding_gap_action_only_where_funds_are_low_and_priority_is_not(guide):
    for r in guide["regions"]:
        has = any(a["id"] == "fund" for a in r["actions"])
        assert has == (r["funding"]["lowest_third"] and r["priority_classification"] in ("High Priority", "Moderate Priority"))


def test_planning_figures_are_shares_of_the_region_families(guide):
    for r in guide["regions"]:
        p = r["planning"]
        if p["families"] and p["poverty_pct"] is not None:
            assert p["poor_families"] == round(p["families"] * p["poverty_pct"] / 100)
            assert p["poor_families"] <= p["families"]


def test_storm_stages_count_down_and_use_known_conditions(guide):
    hours = [s["hours_before"] for s in guide["storm_stages"]]
    assert hours == sorted(hours, reverse=True)
    known = {c["id"] for c in guide["conditions"]}
    assert all(set(a["when"]) <= known for s in guide["storm_stages"] for a in s["actions"])
