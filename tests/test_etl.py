import re

import pandas as pd
import pytest

from etl.config import CLEAN, REFERENCE
from etl.ndrrmf_extract import SARO, assign, peso
from etl.regions import UnknownRegion, to_psgc_region
from etl.s03_ibtracs import add_wind, clean_positive
from etl.s05_dromic import join_split_decimals, pick_provinces, to_number


@pytest.mark.parametrize("name, code", [
    ("Region IV-A", "04"), ("CALABARZON", "04"), ("Region 4A", "04"), ("REGION IV-A (CALABARZON)", "04"),
    ("Region IV-B", "17"), ("MIMAROPA Region", "17"), ("Region I", "01"), ("REGION XI", "11"),
    ("Region XIII", "16"), ("CARAGA", "16"), ("ARMM", "19"), ("Negros Island Region", "18"), ("NCR", "13"),
])
def test_region_aliases(name, code):
    assert to_psgc_region(name) == code + "0" * 8


@pytest.mark.parametrize("province, code", [
    ("Negros Occidental", "18"), ("Bacolod City", "18"), ("Negros Oriental", "18"), ("Siquijor", "18"),
    ("Sulu", "19"), ("Cotabato City", "19"), ("City of Isabela", "09"), ("Isabela", "02"),
])
def test_province_overrides_region_name(province, code):
    assert to_psgc_region("Region VI", province=province) == code + "0" * 8


def test_unknown_region_raises():
    with pytest.raises(UnknownRegion):
        to_psgc_region("Region XX")


def test_missing_winds_become_null():
    assert clean_positive(pd.Series(["35", " ", "", "-9999", "0"])).isna().tolist() == [False, True, True, True, True]


def test_wind_gap_limit():
    times = pd.to_datetime(["2020-01-01 00:00", "2020-01-01 03:00", "2020-01-01 06:00", "2020-01-01 12:00", "2020-01-01 18:00"])
    df = add_wind(pd.DataFrame({"sid": "A", "iso_time": times, "usa_wind": [40.0, None, 60.0, None, 80.0]}))
    assert df.wind_10min_kt.iloc[1] == pytest.approx(50 * 0.93)   # 6-hour gap: filled
    assert pd.isna(df.wind_10min_kt.iloc[3])                      # 12-hour gap: left empty
    assert df.wind_interpolated.tolist() == [False, True, False, False, False]


def test_numbers():
    assert to_number("₱1,234.50") == 1234.5
    assert to_number("-") == 0
    with pytest.raises(ValueError):
        to_number("n/a")
    assert join_split_decimals(["NCR", "7,382,268.8", "1", "-"]) == ["NCR", "7,382,268.81", "-"]


def test_town_sharing_a_province_name_is_dropped():
    def row(label, v):
        return {"label": label, "values": [v], "level": None}
    rows = [row("Laguna", 10.0), row("Rizal", 4.0), row("Quezon", 7.0), row("Rizal", 5.0)]  # first Rizal is a Laguna town
    kept = pick_provinces(rows, row("CALABARZON", 22.0))
    assert [(r["label"], r["values"][0]) for r in kept] == [("Laguna", 10.0), ("Quezon", 7.0), ("Rizal", 5.0)]


@pytest.mark.parametrize("report, column, expected", [
    ("2020_quinta", "affected_families", 239_580), ("2020_quinta", "houses_total_damaged", 8_324),
    ("2020_quinta", "houses_partial_damaged", 91_867), ("2020_quinta", "aid_total_php", 8_862_399.00),
    ("2023_goring_hanna_ineng", "aid_total_php", 137_163_118.34), ("2024_butchoy", "aid_total_php", 19_769_429.52),
])
def test_dromic_totals_match_printed_reports(report, column, expected):
    d = pd.read_parquet(CLEAN / "dromic_region_event.parquet")
    assert float(d.loc[d.report_id == report, column].sum()) == pytest.approx(expected, abs=1)


@pytest.mark.parametrize("text, value", [("3 ,573,509,935", 3573509935), ("1 00,000,000.00", 1e8), ("-", 0), ("", None)])
def test_peso(text, value):
    assert peso(text) == value


@pytest.mark.parametrize("text", ["SARO-BMB-A-20-0000016", "SARO-LGRCB-24-0005324", "SBARO-LGRCB-23-0027552", "SARO-NCR-25-0013602"])
def test_release_order_numbers(text):
    assert SARO.fullmatch(text)


def test_purpose_lines_go_to_the_release_they_are_centred_on():
    lines = [(100, "a1"), (110, "a2"), (120, "a3"), (150, "b1"), (160, "b2")]
    assert assign(lines, [110, 155], optional=False) == ["a1 a2 a3", "b1 b2"]


def test_release_tags_match_provinces_in_the_text():
    """Every province the text names must be covered by the hand-entered regions."""
    r = pd.read_parquet(CLEAN / "ndrrmf_releases.parquet")
    r = r[~r.is_qrf & ~r.purpose.str.contains("Oplan Kalinga")]
    prov = pd.read_csv(REFERENCE / "province_region.csv", dtype=str)
    names = {re.sub(r" \(.*", "", p): c for p, c in zip(prov.province_name, prov.region_psgc)}
    longest_first = re.compile(r"\b(" + "|".join(sorted(map(re.escape, names), key=len, reverse=True)) + r")\b", re.I)
    lower = {k.lower(): v for k, v in names.items()}
    checked = 0
    for row in r.itertuples():
        found = {lower[m.lower()] for m in longest_first.findall(row.purpose)}
        checked += bool(found)
        assert found <= set(row.regions_named_psgc.split(";")), (row.release_id, row.purpose)
    assert checked > 50


def test_release_tags_match_storm_names_in_the_text():
    r = pd.read_parquet(CLEAN / "ndrrmf_releases.parquet")
    for row in r[r.storms != ""].itertuples():
        for storm in row.storms.split(";"):
            assert storm in row.purpose + row.disaster, (row.release_id, storm)
    other = r[r.hazard.isin(["other_hazard", "not_stated"]) & ~r.is_qrf]
    assert not (other.purpose + other.disaster).str.contains("Typhoon|Tropical Cyclone").any()
