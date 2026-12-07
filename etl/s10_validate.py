"""Step 10: check the clean tables and write data/clean/validation_report.json. Exits 1 on a hard failure."""
import json
from datetime import datetime, timezone

import geopandas as gpd
import pandas as pd

from etl.config import CLEAN, CRS_GEO, DATA, INTERIM, N_REGIONS, POVERTY_YEAR, REFERENCE
from etl.regions import to_psgc_region

NULLABLE = {"max_center_wind_10min_kt", "flood100_med_km2", "flood100_high_km2", "flood100_medhigh_pct",
            "surge4_med_km2", "surge4_high_km2", "surge4_medhigh_pct", "displaced_families_cum",
            "displaced_persons_cum", "houses_total_damaged", "houses_partial_damaged"}


def main() -> None:
    hard, warn = [], []

    def check(name: str, ok, detail="") -> None:
        hard.append({"check": name, "ok": bool(ok), "detail": str(detail) if not ok else ""})

    def warn_if(name: str, bad, detail="") -> None:
        if bad:
            warn.append({"check": name, "detail": str(detail)})

    f = pd.read_parquet(CLEAN / "region_features.parquet")
    dim = pd.read_parquet(CLEAN / "dim_region.parquet")
    codes = set(dim.region_psgc)

    # Regions
    check("18 unique regions in final table", len(f) == N_REGIONS and f.region_psgc.is_unique, len(f))
    check("codes are 10-digit strings", f.region_psgc.str.fullmatch(r"\d{10}").all())
    for t in ["poverty_region_year", "storm_region_event", "hazard_region", "dromic_region_event"]:
        found = set(pd.read_parquet(CLEAN / f"{t}.parquet").region_psgc)
        check(f"{t}: no unknown regions", found <= codes, found - codes)

    # Geometry
    geo = gpd.read_parquet(CLEAN / "geo_region.geoparquet")
    check("region geometry valid, non-empty, 18 rows",
          geo.is_valid.all() and not geo.is_empty.any() and set(geo.region_psgc) == codes)
    tracks = gpd.read_parquet(CLEAN / "storm_tracks_par.geoparquet")
    check("stored layers use EPSG:4326", geo.crs == CRS_GEO and tracks.crs == CRS_GEO, (geo.crs, tracks.crs))
    diff = (100 * (dim.land_area_km2 / dim.land_area_km2_equal_area - 1)).abs()
    warn_if("area vs equal-area projection > 1.5%", (diff > 1.5).any(), dim.region_short[diff > 1.5].tolist())

    # Values
    nulls = f.drop(columns=list(NULLABLE)).isna().sum()
    check("no nulls in required columns", nulls.sum() == 0, nulls[nulls > 0].to_dict())
    num = f.select_dtypes("number")
    check("no negative values or -9999", (num.fillna(0) >= 0).all().all())
    pct = num[[c for c in num if "pct" in c]]
    check("percentages within 0-100", pct.fillna(0).le(100).all().all())
    check("wind at most 200 kt", f.max_center_wind_10min_kt.fillna(0).max() <= 200)
    hz = pd.read_parquet(CLEAN / "hazard_region.parquet")
    area = hz.groupby(["hazard", "region_psgc"]).agg(a=("area_km2", "sum"), m=("mapped_km2", "first"))
    check("hazard area within mapped land", (area.a <= area.m + 0.01).all())
    for layer in ["flood", "surge"]:
        low = f[f[f"{layer}_mapped_pct"] < 90]
        warn_if(f"{layer}_mapped_pct below 90", len(low), low.set_index("region_short")[f"{layer}_mapped_pct"].round(1).to_dict())

    # Poverty equals the PSA source
    src = pd.read_parquet(DATA / "PSA/Poverty/Poverty_Thresholds_Incidence/subnational_poverty_incidence_2018_2023.parquet")
    src = src[(src.geo_level == "Region") & (src.fiscal_year == POVERTY_YEAR)]
    want = dict(zip(src.region.map(to_psgc_region), src.fam_pov_pct))
    check("poverty incidence equals PSA", f.set_index("region_psgc")[f"fam_pov_pct_{POVERTY_YEAR}"].to_dict() == want)
    mag = pd.read_parquet(DATA / "PSA/Poverty/Poverty_Magnitudes/subnational_poverty_magnitudes_2018_2023.parquet")
    nat = mag[(mag.is_national_total == 1) & (mag.fiscal_year == POVERTY_YEAR)].poor_fam_k.iloc[0]
    total = f[f"poor_fam_k_{POVERTY_YEAR}"].sum()
    check("poor families sum to the national figure", abs(total - nat) < 0.2, (total, nat))

    # Storms
    st = pd.read_parquet(CLEAN / "storm_region_event.parquet")
    haiyan = st[(st.name == "HAIYAN") & (st.season == 2013) & st.crossed]
    check("Haiyan 2013 crosses Region VIII", "0800000000" in set(haiyan.region_psgc))

    # DROMIC
    failures = (INTERIM / "dromic_failures.txt").read_text(encoding="utf-8").strip()
    check("every included DROMIC report passes its checks", not failures, failures)
    d = pd.read_parquet(CLEAN / "dromic_region_event.parquet")
    events = pd.read_csv(REFERENCE / "dromic_events.csv", dtype=str)
    check("all included reports are terminal", d.is_terminal.all())
    missing = set(events[events.include == "1"].report_id) - set(d.report_id)
    check("all included reports are in the output", not missing, missing)
    issues = pd.read_csv(REFERENCE / "dromic_source_issues.csv")
    parts = d[["aid_dswd_php", "aid_lgu_php", "aid_ngo_php", "aid_other_php"]].sum(axis=1)
    off = d[((parts - d.aid_total_php).abs() >= 5) & ~d.report_id.isin(issues[issues.table == "aid"].report_id)]
    check("aid sources sum to total (except logged source errors)", off.empty, off.report_id.tolist())
    n = d.report_id.nunique()
    warn_if("fewer than 10 DROMIC reports", n < 10, f"{n} reports: impact and aid totals are not representative yet")
    warn_if("errors printed in DROMIC sources", len(issues), (issues.report_id + ": " + issues.note).tolist())

    # Cross-check against the independent HDX compilation
    v = pd.read_parquet(CLEAN / "aid_validation.parquet")
    v = v[(v.geo == "PHL") & (v.event == "Quinta") & (v.year == 2020)]
    compare = {}
    for r in v.itertuples():
        ours = float(d.loc[d.report_id == "2020_quinta", r.metric].sum())
        compare[r.metric] = {"ours": ours, "hdx": float(r.value)}
        warn_if(f"Quinta {r.metric} differs from HDX by more than 5%", abs(ours - r.value) > 0.05 * max(ours, 1), compare[r.metric])

    # NDRRMF releases
    r = pd.read_parquet(CLEAN / "ndrrmf_releases.parquet")
    g = r.groupby(["file", "programme"]).agg(a=("total_php", "sum"), p=("printed_programme_total_php", "first"))
    check("NDRRMF releases sum to every printed programme total", ((g.a - g.p).abs() <= 1).all(), g.to_dict())
    check("NDRRMF release ids unique", r.release_id.is_unique)
    check("NDRRMF: no release appears in two reports", (r.groupby("saro").file.nunique() == 1).all())
    years = pd.to_datetime(r.saro_date).dt.year
    check("NDRRMF release dates fall in the report year", (years == r.file.str.extract(r"(\d{4})\.pdf")[0].astype(int)).all())
    check("NDRRMF: QRF top-ups are not given to a hazard or region",
          (r[r.is_qrf].hazard == "not_stated").all() and r[r.is_qrf].region_psgc.isna().all())
    typhoon = r[r.hazard == "typhoon"]
    single = typhoon[typhoon.region_scope == "single"].total_php.sum()
    check("NDRRMF regional totals equal single-region releases",
          abs(f.ndrrmf_typhoon_single_region_php.sum() - single) <= 1)
    warn_if("NDRRMF typhoon money that cannot be placed in one region", single < typhoon.total_php.sum(),
            f"PHP {(typhoon.total_php.sum() - single) / 1e9:.1f}B of {typhoon.total_php.sum() / 1e9:.1f}B")
    partial = sorted(x for x in r.file.unique() if "November" in x)
    warn_if("NDRRMF reports that stop in November", partial, partial)

    # File sizes
    sizes = {p.name: p.stat().st_size for p in CLEAN.iterdir() if p.suffix in {".parquet", ".geoparquet"}}
    warn_if("a clean file exceeds 10 MB", max(sizes.values()) > 10e6, sizes)
    warn_if("clean folder exceeds 40 MB", sum(sizes.values()) > 40e6, sum(sizes.values()))

    ok = all(c["ok"] for c in hard)
    report = {"generated_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"), "passed": ok,
              "hard_checks": hard, "warnings": warn, "quinta_vs_hdx": compare, "file_bytes": sizes}
    (CLEAN / "validation_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    for c in hard:
        print(f"  {'ok  ' if c['ok'] else 'FAIL'} {c['check']} {c['detail']}")
    for w in warn:
        print(f"  warn {w['check']}: {w['detail']}")
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
