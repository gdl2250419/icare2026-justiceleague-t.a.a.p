"""Risk engine tests. Expected numbers are worked out by hand in the comments."""
import json
import math
from fractions import Fraction

import jsonschema
import numpy as np
import pandas as pd
import pytest

from etl.regions import province_pcode, province_regions
from risk import outputs
from risk.analysis import shifted
from risk.funding import low_funded
from risk.indicators import families_by_province, families_by_region, houses_destroyed, landlocked
from risk.model import classify, normalise, percentile, score
from risk.run import build, load_config, main

CFG = load_config()
N = 12
REGIONS = [f"{i:02d}00000000" for i in range(1, N + 1)]


def model_inputs():
    """12 regions. Every indicator rises with the region number, so region k scores 100 * (k - 1) / 11."""
    raw = pd.DataFrame({i: np.arange(1.0, N + 1) for i in CFG["indicators"]}, index=REGIONS)
    return raw, pd.DataFrame(True, index=raw.index, columns=raw.columns)


def run(raw, applicable, cfg=CFG):
    res = score(raw, applicable, cfg)
    return res["regions"].set_index("region_psgc"), res["factors"].set_index(["region_psgc", "factor_id"])


# Weights

def test_weights():
    for f in CFG["factors"]:
        assert sum(i["weight"] for i in CFG["indicators"].values() if i["factor"] == f) == 100
    assert {f: c["weight"] for f, c in CFG["factors"].items()} == {"A": 30, "B": 25, "C": 20, "D": 15}


def test_weight_shift_keeps_the_total():
    # A 20/30/25/25 with A1 +10: A1 = 30, and the other 80 points shrink to 70, so A2 = 30 * 70 / 80 = 26.25
    w = shifted({"A1": 20, "A2": 30, "A3": 25, "A4": 25}, "A1", 10)
    assert sum(w.values()) == 100 and w["A1"] == 30 and w["A2"] == Fraction(105, 4)


# Normalisation

def test_percentile_with_ties():
    # Ranks of 5, 7, 7, 9 are 1, 2.5, 2.5, 4, so scores are 0, 50, 50, 100
    assert percentile(pd.Series([5, 7, 7, 9])).tolist() == [0, 50, 50, 100]


def test_direction():
    x = pd.Series(np.arange(10.0), name="x")
    up, _ = normalise(x, True, "percentile_rank", 10)
    down, _ = normalise(x, False, "percentile_rank", 10)
    assert up.is_monotonic_increasing and down.is_monotonic_decreasing and (up + down == 100).all()


@pytest.mark.parametrize("values, status", [([3.0] * 12, "non_discriminating"), ([1.0, 2.0] * 4 + [np.nan] * 4, "insufficient_n")])
def test_unusable_columns(values, status):
    s, got = normalise(pd.Series(values), True, "percentile_rank", 10)
    assert got == status and s.isna().all()


@pytest.mark.parametrize("bad", [-1.0, np.inf])
def test_invalid_values_raise(bad):
    with pytest.raises(ValueError):
        normalise(pd.Series([bad, *range(11)], name="x"), True, "percentile_rank", 10)


# Scores by hand

def test_overall_score_by_hand():
    raw, app = model_inputs()
    r, _ = run(raw, app)
    # Region 1 is lowest everywhere, region 12 highest, region 7 is at 6/11
    assert r.priority_score.iloc[0] == 0 and r.priority_score.iloc[-1] == pytest.approx(100)
    assert r.priority_score.iloc[6] == pytest.approx(600 / 11)


def test_factor_weights_by_hand():
    raw, app = model_inputs()
    raw["B1"] = raw.B1.values[::-1]  # the top region becomes the lowest in B
    r, _ = run(raw, app)
    # Region 12: (30*100 + 25*0 + 20*100 + 15*100) / 90 = 6500 / 90
    assert r.priority_score.iloc[-1] == pytest.approx(6500 / 90)


@pytest.mark.parametrize("indicator", list(CFG["indicators"]))
def test_higher_value_never_lowers_the_score(indicator):
    raw, app = model_inputs()
    before = run(raw, app)[0].priority_score.iloc[4]
    raw.iloc[4, raw.columns.get_loc(indicator)] = 100.0
    assert run(raw, app)[0].priority_score.iloc[4] > before


# Missing data

def test_exactly_75_percent_passes_and_reweights_inside_the_factor():
    raw, app = model_inputs()
    raw.iloc[-1, raw.columns.get_loc("A3")] = np.nan
    raw.iloc[-1, raw.columns.get_loc("A1")] = 0.0  # lowest in A1
    _, f = run(raw, app)
    a = f.loc[(REGIONS[-1], "A")]
    # (20*0 + 30*100 + 25*100) / 75
    assert a.status == "calculated_reduced_coverage" and a.coverage_of_applicable_weight == 75
    assert a.factor_score == pytest.approx(5500 / 75)


def test_below_75_percent_fails_and_factor_weights_are_not_moved():
    raw, app = model_inputs()
    raw.iloc[-1, raw.columns.get_loc("C2")] = np.nan  # leaves 50%
    r, f = run(raw, app)
    c, top = f.loc[(REGIONS[-1], "C")], r.iloc[-1]
    assert c.status == "insufficient" and pd.isna(c.factor_score) and c.factor_score_unsupported == pytest.approx(100)
    assert top.calculation_status == "provisional" and top.priority_classification == "Unclassified" and pd.isna(top.priority_score)
    # A, B and D score 100, so points are 70/90. The missing 20/90 could add up to 100/90*20
    assert top.partial_weighted_points == pytest.approx(7000 / 90) and top.available_factor_weight_share == pytest.approx(70 / 90)
    assert top.score_if_missing_factors_highest == pytest.approx(100)


def test_not_applicable_is_removed_from_coverage():
    raw, app = model_inputs()
    app.iloc[-1, app.columns.get_loc("A4")] = False
    raw.iloc[-1, raw.columns.get_loc("A4")] = np.nan
    _, f = run(raw, app)
    a = f.loc[(REGIONS[-1], "A")]
    assert a.status == "calculated" and a.coverage_of_applicable_weight == 100 and a.coverage_of_original_weight == 75
    # Also missing A3: 50 of 75 applicable points = 66.7%, so it fails
    raw.iloc[-1, raw.columns.get_loc("A3")] = np.nan
    assert run(raw, app)[1].loc[(REGIONS[-1], "A")].status == "insufficient"


def test_whole_factor_missing():
    raw, app = model_inputs()
    raw["D1"] = np.nan
    r, f = run(raw, app)
    assert (r.calculation_status == "provisional").all() and (f.xs("D", level=1).status == "unavailable").all()


# Classes

@pytest.mark.parametrize("value, name", [
    (0, "Lower Priority"), (39.99, "Lower Priority"), (39.999999, "Lower Priority"), (40, "Moderate Priority"),
    (69.99, "Moderate Priority"), (69.999999, "Moderate Priority"), (70, "High Priority"), (100, "High Priority")])
def test_class_boundaries(value, name):
    assert classify(value, CFG["thresholds"]) == name


@pytest.mark.parametrize("value", [-0.01, 100.01, math.nan, math.inf])
def test_invalid_scores_are_not_classified(value):
    with pytest.raises(ValueError):
        classify(value, CFG["thresholds"])


# Funding

def test_lowest_third_includes_ties():
    # 10 regions: the lowest ceil(10/3) = 4. The 4th and 5th are tied, so 5 are flagged
    s = pd.Series([1, 2, 3, 4, 4, 6, 7, 8, 9, 10.0])
    assert low_funded(s, [1, 3], 9).sum() == 5
    assert low_funded(s.iloc[:8], [1, 3], 9) is None


# Derivation on the real data

def test_geography_and_denominators():
    assert landlocked() == {"1400000000"}
    fam = families_by_province()
    by_region = fam.groupby(fam.index.map(province_regions())).sum()
    assert np.allclose(by_region, families_by_region().reindex(by_region.index))
    nir = {province_pcode(p) for p in ("Negros Occidental", "Negros Oriental", "Siquijor")}
    assert {p for p in fam.index if province_regions()[p] == "1800000000"} == nir


def test_damage_uses_each_storm_once():
    d = houses_destroyed()
    assert (d.destroyed_2006_2020_510.dropna() >= 0).all()
    # Haiyan, Melor, Hagupit and others: Eastern Visayas must be among the two worst
    assert "0800000000" in d.drop("1800000000").rate_per_1000.nlargest(2).index


# Full run

@pytest.fixture(scope="module")
def folder(tmp_path_factory):
    return main(tmp_path_factory.mktemp("run"))


def read(folder, name):
    return json.loads((folder / f"{name}.json").read_text(encoding="utf-8"))


def test_outputs_match_schemas(folder):
    for name in [*outputs.ROWS, "methodology", "validation_report"]:
        jsonschema.validate(read(folder, name), json.loads((folder / "schemas" / f"{name}.schema.json").read_text(encoding="utf-8")))


def test_full_run_content(folder):
    rows = read(folder, "regional_priority")["data"]
    assert [r["region_psgc"] for r in rows] == sorted(r["region_psgc"] for r in rows) and len(rows) == 18
    assert [r["region_short"] for r in rows if r["calculation_status"] == "provisional"] == ["NIR"]
    assert read(folder, "validation_report")["data"]["independent_verification"]["passed"]
    words = json.dumps([read(folder, n) for n in outputs.ROWS]).lower()
    assert "underfunded" not in words and "funding_gap" not in words


def test_runs_are_identical(folder, tmp_path):
    again = main(tmp_path)
    for name in [*outputs.ROWS, "methodology", "validation_report"]:
        a, b = read(folder, name), read(again, name)
        for v in outputs.VOLATILE:
            a.pop(v), b.pop(v)
        assert a == b, name


def test_funding_does_not_affect_scores(monkeypatch):
    from risk import funding
    before = build(CFG)["regional_priority"].priority_score
    original = funding.load

    def doubled(ratio):
        d, out = original(ratio)
        return d.assign(amount=d.amount * 2), out
    monkeypatch.setattr(funding, "load", doubled)
    pd.testing.assert_series_equal(before, build(CFG)["regional_priority"].priority_score)
