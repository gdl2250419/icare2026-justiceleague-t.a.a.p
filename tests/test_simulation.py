"""The hypothetical storms (risk/simulation.py): labelled as simulations, scored by a stated, monotonic rule, kept apart from history."""
import json

import pytest

from etl.config import DATA
from risk.simulation import INTENSITIES, SPEEDS, STORMS, WEIGHTS

SIM = DATA / "ui" / "simulation"
INDEX = json.loads((SIM / "index.json").read_text(encoding="utf-8"))
DOCS = {r["id"]: json.loads((SIM / f"{r['id']}.json").read_text(encoding="utf-8")) for r in INDEX["scenarios"]}


def test_every_scenario_is_written_and_labelled_hypothetical():
    assert len(DOCS) == len(STORMS) * len(SPEEDS) * len(INTENSITIES)
    assert INDEX["simulated"] and INDEX["data_class"] == "simulated" and "not PAGASA" in INDEX["disclaimer"]
    assert {s["name"] for s in INDEX["storms"]} == {"Amihan", "Bagwis"} and all(s["hypothetical"] for s in INDEX["storms"])
    for d in DOCS.values():
        assert d["simulated"] and d["data_class"] == "simulated" and d["rain"]["simulated"]
        assert d["disclaimer"].startswith("HYPOTHETICAL SIMULATION") and "not a PAGASA advisory" in d["disclaimer"]
        assert d["storm"]["sid"].startswith("SIM-") and d["storm"]["size_source"] == "SIM"


def test_score_is_the_sum_of_its_weighted_parts():
    assert sum(WEIGHTS.values()) == 100
    for d in DOCS.values():
        parts = d["risk"]["parts"]
        assert d["risk"]["score"] == pytest.approx(sum(p["weight"] * p["value"] / 100 for p in parts), abs=0.2)
        assert 0 <= d["risk"]["score"] <= 100


@pytest.mark.parametrize("storm", STORMS)
@pytest.mark.parametrize("speed", SPEEDS)
def test_a_stronger_storm_never_scores_lower(storm, speed):
    s = [DOCS[f"{storm}-{speed}-{i}"]["risk"]["score"] for i in ("sts", "ty", "sty")]
    assert s == sorted(s)


@pytest.mark.parametrize("storm", STORMS)
def test_a_faster_storm_reaches_land_sooner(storm):
    hours = [DOCS[f"{storm}-{v}-ty"]["summary"]["landfall"]["hour"] for v in ("slow", "moderate", "fast")]
    assert hours == sorted(hours, reverse=True)


def test_analogs_are_real_past_storms_ranked_by_similarity():
    for d in DOCS.values():
        scores = [a["similarity"]["score"] for a in d["analogs"]]
        assert scores == sorted(scores, reverse=True) and len(scores) == 8
        assert all((DATA / "ui" / "storms" / f"{a['sid']}.json").exists() for a in d["analogs"])


def test_each_storm_reaches_its_own_regions():
    # Amihan: Eastern Visayas and Bicol; Bagwis: Northern and Central Luzon
    expect = {"amihan": ({"0800000000"}, {"0800000000", "0500000000"}), "bagwis": ({"0200000000", "0300000000"}, {"0200000000", "0300000000"})}
    for d in DOCS.values():
        landfall, hit = expect[d["controls"]["storm"]]
        assert d["summary"]["landfall"]["region_psgc"] in landfall
        assert hit <= {r["region_psgc"] for r in d["regions"] if r["crossed"]} | landfall


def test_the_timeline_has_the_standard_lead_times():
    for d in DOCS.values():
        assert [e["hour"] for e in d["timeline"]] == [0, 6, 12, 24, 48, 72]


def test_simulated_rain_follows_the_wind_and_has_a_level():
    for d in DOCS.values():
        assert len(d["rain"]["peak_mm_h"]) == len(d["storm"]["hours"])
        for r in d["regions"]:
            assert r["rain_total_mm"] >= 0 and r["rain_level"] in (None, "light", "moderate", "heavy", "extreme")
    for k in STORMS:
        peaks = [DOCS[f"{k}-moderate-{i}"]["summary"]["peak_rain_mm_h"] for i in ("sts", "ty", "sty")]
        assert peaks == sorted(peaks)


def test_amihan_intensifies_and_bagwis_weakens_before_landfall():
    a, b = DOCS["amihan-moderate-sty"], DOCS["bagwis-moderate-ty"]
    assert "Intensifying" in [e["phase"] for e in a["timeline"]]
    assert "Weakening" in [e["phase"] for e in b["timeline"]]


def test_regions_keep_the_backend_priority_as_given():
    from risk.simulation import load_factors
    f = load_factors()
    for d in DOCS.values():
        for r in d["regions"]:
            assert r["priority_score"] == f[r["region_psgc"]]["priority_score"]
            assert r["priority_classification"] == f[r["region_psgc"]]["priority_classification"]


def test_the_analog_library_is_historical_and_matches_the_scenarios():
    """The library the app matches custom storms with holds the same past storms the scenarios were scored on."""
    lib = json.loads((SIM / "analogs.json").read_text(encoding="utf-8"))
    assert lib["data_class"] == "historical"
    assert len(lib["storms"]) == INDEX["history_storms_compared"]
    sids = {s["sid"] for s in lib["storms"]}
    for doc in DOCS.values():
        assert {a["sid"] for a in doc["analogs"]} <= sids
    for s in lib["storms"]:
        assert len(s["lon"]) == len(s["lat"]) >= 1
        assert (DATA / "ui" / "storms" / f"{s['sid']}.json").exists()  # a real past storm the app can replay
