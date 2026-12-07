"""Step 8: clean the Red Cross 510 municipality dataset and test it against other sources.

Only columns that pass a test are kept. The tests, their results and the rejected columns are written to
data/clean/redcross510_quality.json. The file covers 39 selected storms, 2006-2020, and has no data dictionary.
"""
import json

import numpy as np
import pandas as pd

from etl.config import CLEAN, RAW, REFERENCE, TYPHOON_KT
from etl.io_utils import record_sources, write_clean


SOURCE = RAW / "redcross510" / "doi-10.17026-ss-ltzmw8" / "base_inc_data.csv"
DOI = "https://doi.org/10.17026/SS/LTZMW8"
# Province codes from before later boundary changes -> current region (both BARMM)
OLD_PROVINCES = {"38": "1900000000", "98": "1900000000"}  # undivided Maguindanao, Cotabato City
MATERIALS = {f"VUL_{r}Roof_{w}Wall": f"roof_{r.lower()}_wall_{w.lower()}_pct"
             for r in ("Strong", "Light", "Salvaged") for w in ("Strong", "Light", "Salvage")}
# Manila's 14 districts are filled with 1 housing unit and 100% values
PLACEHOLDER_MAX_UNITS = 10
# Northern Samar damage for this January 2015 storm is far above DROMIC (22,778 vs 672 houses nationwide)
EXCLUDED_DAMAGE = {"mekkhala2015"}
MIN_REGION_COVERAGE = 0.70   # housing units / PSA families 2018
HDX_NAMES = {
    "Glenda": "rammasun2014", "Luis": "kalmaegi2014", "Mario": "fung-wong2014", "Ruby": "hagupit2014",
    "Seniang": "jangmi2014", "Amang": "mekkhala2015", "Ineng": "goni2015", "Lando": "koppu2015", "Kabayan": "mujigae2015",
    "Nona": "melor2015", "Karen": "sarika2016", "Lawin": "haima2016", "Ompong": "mangkhut2018", "Rosita": "yutu2018",
    "Tisoy": "kammuri2019", "Ursula": "phanfone2019", "Ambo": "vongfong2020", "Quinta": "molave2020", "Rolly": "goni2020",
    "Ulysses": "vamco2020"}
REJECTED = {
    "GEN_stormsurge_per, GEN_Bu_p_inSSA and related": "Fails the check against UP NOAH surge maps: 0% for coastal Western Visayas",
    "VUL_pantawid_pamilya_beneficiary": "Cash transfer share. Aimed at the poor, so it repeats poverty incidence",
    "VUL_vulnerable_groups, VUL_poverty_perc": "Not defined in the source. Poverty values do not match PSA incidence",
    "Population(2020 Census)": "Blank for 142 municipalities, including 29 of 30 in NCR",
    "TOP_*, GEN_coast*, GEN_landslide*": "Not needed",
}


def spearman(a: pd.Series, b: pd.Series) -> float:
    return float(a.rank().corr(b.rank()))


def load() -> pd.DataFrame:
    d = pd.read_csv(SOURCE, low_memory=False).drop(columns="Unnamed: 0").rename(columns={"Mun_Code": "mun_code"})
    prov = pd.read_csv(REFERENCE / "province_region.csv", dtype=str)
    region = dict(zip(prov.province_pcode.str[-2:], prov.region_psgc)) | OLD_PROVINCES
    d["region_psgc"] = d.mun_code.str[4:6].map(region)
    if d.region_psgc.isna().any():
        raise ValueError(f"Unmapped province codes: {set(d[d.region_psgc.isna()].mun_code.str[:6])}")
    return d


def municipalities(d: pd.DataFrame) -> pd.DataFrame:
    static = [*MATERIALS, "VUL_Housing_Units"]
    if (d.groupby("mun_code")[static].nunique() > 1).any().any():
        raise ValueError("Housing values differ between storms for one municipality")
    m = d.sort_values("Municipality").drop_duplicates("mun_code")
    out = m[["mun_code", "region_psgc"]].assign(municipality=m.Municipality)
    out["is_placeholder"] = m.VUL_Housing_Units <= PLACEHOLDER_MAX_UNITS
    out["housing_units"] = m.VUL_Housing_Units
    total = m[list(MATERIALS)].sum(axis=1)
    for old, new in MATERIALS.items():
        out[new] = m[old]
    # Shares add up to 89-100% because some units have no stated material, so use stated units only
    out["materials_stated_pct"] = total
    out["weak_housing_pct"] = 100 * (1 - m.VUL_StrongRoof_StrongWall / total)
    both = [c for c in MATERIALS if "StrongRoof" not in c and "StrongWall" not in c]
    out["weak_roof_and_wall_pct"] = 100 * m[both].sum(axis=1) / total
    values = [c for c in out if c.endswith("_pct") or c == "housing_units"]
    out.loc[out.is_placeholder, values] = np.nan
    return out.sort_values("mun_code").reset_index(drop=True)


def storms(d: pd.DataFrame) -> pd.DataFrame:
    import geopandas as gpd
    t = gpd.read_parquet(CLEAN / "storm_tracks_par.geoparquet")[["sid", "name", "season"]].drop_duplicates()
    key = t.name.str.lower() + t.season.astype(str)
    sid = dict(zip(key, t.sid))
    g = d.groupby(["mun_code", "typhoon"]).DAM_perc_dmg
    conflict = (g.transform("max") - g.transform("min")) > 1e-9
    # Repeated keys differ only in damage: keep the highest reported value and flag it
    e = d.assign(damage_conflict=conflict).sort_values("DAM_perc_dmg", ascending=False, na_position="last")
    e = e.drop_duplicates(["mun_code", "typhoon"]).sort_values(["typhoon", "mun_code"])
    excluded = e.typhoon.isin(EXCLUDED_DAMAGE) & e.DAM_perc_dmg.notna()
    return pd.DataFrame({
        "typhoon": e.typhoon, "sid": e.typhoon.map(sid), "year": e.typhoon.str[-4:].astype("int16"),
        "mun_code": e.mun_code, "region_psgc": e.region_psgc,
        "rain_total_mm": e.HAZ_rainfall_Total,
        # The source gives mean mm per hour over the wettest 6 and 24 hours
        "rain_max_6h_mm": e.HAZ_rainfall_max_6h * 6, "rain_max_24h_mm": e.HAZ_rainfall_max_24h * 24,
        "wind_max_ms": e.HAZ_v_max, "track_distance_km": e.HAZ_dis_track_min,
        "houses_destroyed_pct": e.DAM_perc_dmg.mask(excluded),
        "damage_status": np.select([excluded, e.DAM_perc_dmg.isna()], ["excluded", "not_reported"], "reported"),
        "damage_conflict": e.damage_conflict,
    }).reset_index(drop=True)


def quality(d: pd.DataFrame, m: pd.DataFrame, e: pd.DataFrame) -> dict:
    tests = []

    def test(name, passed, result, rule):
        tests.append({"test": name, "passed": bool(passed), "result": result, "rule": rule})

    ok = ((e.rain_total_mm >= 0.99 * e.rain_max_24h_mm) & (e.rain_max_24h_mm >= 0.99 * e.rain_max_6h_mm)).mean()
    test("Rainfall: total >= wettest 24 h >= wettest 6 h after unit conversion", ok > 0.99, round(float(ok), 4), "> 0.99 of rows")

    ours = pd.read_parquet(CLEAN / "storm_region_event.parquet")
    theirs = e.groupby(["sid", "region_psgc"]).agg(dist=("track_distance_km", "min"), wind=("wind_max_ms", "max")).reset_index()
    j = theirs.merge(ours, on=["sid", "region_psgc"])
    gap = float((j.dist - j.min_dist_km).abs().median())
    test("Distance to track agrees with IBTrACS", gap < 10, {"storm_region_pairs": len(j), "median_gap_km": round(gap, 2)}, "median gap < 10 km")
    r = spearman(j.wind, j.max_center_wind_10min_kt)
    test("Wind agrees with IBTrACS", r > 0.6, round(r, 3), "rank correlation > 0.6")

    pov = pd.read_parquet(CLEAN / "poverty_region_year.parquet").query("year == 2018").set_index("region_psgc")
    fam = 1e5 * pov.poor_fam_k / pov.fam_pov_pct
    cover = m.groupby("region_psgc").housing_units.sum() / fam
    usable = cover >= MIN_REGION_COVERAGE
    test("Housing units against PSA families 2018", cover.drop("1800000000").between(0.7, 1.05).all(),
         {k: round(float(v), 3) for k, v in cover.items()}, "0.70-1.05 in every region except NIR")
    stated = m.materials_stated_pct.dropna()
    test("Housing material shares add up", (stated > 100.01).sum() == 0 and (stated >= 95).mean() > 0.99,
         {"min": round(float(stated.min()), 1), "share_of_municipalities_at_least_95": round(float((stated >= 95).mean()), 4)}, "<= 100, and >= 95 in 99% of municipalities")

    hdx = pd.read_parquet(CLEAN / "aid_validation.parquet").query("metric == 'houses_total_damaged' and geo != 'PHL'")
    hdx = hdx.assign(typhoon=hdx.event.map(HDX_NAMES)).dropna(subset="typhoon")
    h = e.merge(m[["mun_code", "housing_units"]], on="mun_code")
    h["destroyed"] = h.houses_destroyed_pct * h.housing_units / 100
    dmg = h.groupby(["typhoon", "region_psgc"]).destroyed.sum(min_count=1).dropna().reset_index()
    j = dmg.merge(hdx, left_on=["typhoon", "region_psgc"], right_on=["typhoon", "geo"])
    r, ratio = spearman(j.destroyed, j.value), float(j.destroyed.sum() / j.value.sum())
    test("Destroyed houses against HDX/DROMIC 2014-2020", r > 0.85 and 0.8 < ratio < 1.2,
         {"storm_region_pairs": len(j), "rank_correlation": round(r, 3), "total_ratio": round(ratio, 3)},
         "rank correlation > 0.85 and total within 20%. Not fully independent: both use DROMIC and were compiled by 510")

    surge = d.drop_duplicates("mun_code")
    surge = surge[surge.VUL_Housing_Units > PLACEHOLDER_MAX_UNITS]
    share = (surge.GEN_Bu_p_inSSA * surge.VUL_Housing_Units).groupby(surge.region_psgc).sum() / surge.groupby("region_psgc").VUL_Housing_Units.sum()
    noah = pd.read_parquet(CLEAN / "hazard_region.parquet").query("hazard == 'surge4'").groupby("region_psgc").pct_mapped_land.sum()
    both = pd.concat([share, noah], axis=1).dropna()
    r = spearman(both.iloc[:, 0], both.iloc[:, 1])
    rejected_test = {"test": "Buildings in surge zones against UP NOAH", "passed": bool(r > 0.6), "result": round(r, 3),
                     "rule": "rank correlation > 0.6. Failed, so the column is not kept"}

    strong = ours[ours.season.between(2006, 2020) & ours.crossed & (ours.max_center_wind_10min_kt >= TYPHOON_KT)]
    have = strong.sid.isin(set(e.sid.dropna()))
    return {
        "tests_for_kept_columns": tests, "tests_for_rejected_columns": [rejected_test], "rejected_columns": REJECTED,
        "regions_usable_for_housing_rainfall_and_damage": {k: bool(v) for k, v in usable.items()},
        "typhoons_crossing_region_2006_2020": {k: {"in_ibtracs": int(len(g)), "in_510": int(have[g.index].sum())}
                                               for k, g in strong.groupby("region_psgc")},
        "rows": {"source": len(d), "clean": len(e), "repeated_rows_removed": len(d) - len(e),
                 "conflicting_damage_keys": int(e.damage_conflict.sum()), "placeholder_municipalities": int(m.is_placeholder.sum()),
                 "storms_not_in_par_tracks": sorted(e[e.sid.isna()].typhoon.unique()),
                 "damage_rows_excluded": int((e.damage_status == "excluded").sum())},
    }


def main() -> None:
    d = load()
    m, e = municipalities(d), storms(d)
    record_sources([{"path": SOURCE, "source": "Netherlands Red Cross 510 / University of Twente", "url": DOI,
                     "licence": "See the DANS record"}])
    write_clean(m, "redcross510_municipality.parquet")
    write_clean(e, "redcross510_storm_municipality.parquet")
    q = quality(d, m, e)
    (CLEAN / "redcross510_quality.json").write_text(json.dumps(q, indent=2, ensure_ascii=False), encoding="utf-8")
    for t in q["tests_for_kept_columns"]:
        print(f"  {'ok  ' if t['passed'] else 'FAIL'} {t['test']}: {t['result']}")
    print("  ", q["rows"], q["typhoons_crossing_region_2006_2020"])
    if not all(t["passed"] for t in q["tests_for_kept_columns"]):
        raise SystemExit("A kept Red Cross 510 column failed its check")


if __name__ == "__main__":
    main()
