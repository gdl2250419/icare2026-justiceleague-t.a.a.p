"""Phase 0: data inventory and indicator feasibility. No scoring.

    python -m risk.phase0

Writes outputs/typhoon_risk/phase0/. Feasibility judgements are in risk/phase0_feasibility.csv; coverage figures
and the go/stop decision are computed here.
"""
import json
import re
from pathlib import Path

import pandas as pd

from etl.config import CLEAN, DATA, RAW, REFERENCE, ROOT
from etl.io_utils import sha256
from etl.regions import dim_region

OUT = ROOT / "outputs" / "typhoon_risk" / "phase0"
REDCROSS = RAW / "redcross510" / "doi-10.17026-ss-ltzmw8" / "base_inc_data.csv"
FEASIBILITY = Path(__file__).with_name("phase0_feasibility.csv")
THRESHOLD = 75
GEO = re.compile(r"region|province|municipality|geo_name|^lgu|mun_code|psgc|geometry|latitude|longitude|island_group|uacs", re.I)
TIME = re.compile(r"year|date|iso_time|season|^period|month|quarter|first_time", re.I)
SUFFIX_UNITS = {"_thousand_php": "thousand PHP", "_k_php": "thousand PHP", "_php_bil": "billion PHP", "_php": "PHP",
                "_pct": "%", "_mt": "metric tons", "_ha": "hectares", "_km2": "km2", "_km": "km", "_kt": "knots",
                "_kph": "km/h", "_k": "thousands", "_thousands": "thousands"}

# dataset name -> (temporal class, unit note, limitation)
NOTES = {
    "storm_region_event": ("historical event data", "wind in knots, 10-minute equivalent", "1980-2025; filter to 2006-2025. Wind is at the storm centre"),
    "storm_tracks_par": ("historical event data", "wind in knots", "USA_WIND covers 89.8% of 6-hourly points; gaps are weak systems"),
    "hazard_region": ("modelled hazard scenario", "km2 and % of mapped land", "Scenario maps, not dated events. Four provinces have no flood map"),
    "dromic_region_event": ("historical disaster impact data", "persons, families, houses, nominal PHP", "11 terminal reports, 2020-2024. Two logged source errors. A region with no row is unreported, not zero"),
    "poverty_region_year": ("historical socioeconomic data", "% of families", "2018, 2021 and 2023"),
    "subnational_poverty_incidence_2018_2023": ("historical socioeconomic data", "%", "Regional population incidence is rounded to whole numbers"),
    "subnational_poverty_magnitudes_2018_2023": ("historical socioeconomic data", "thousands", "With incidence, implies family and population totals (approximate)"),
    "region_vital_mortality_1992_2023": ("historical socioeconomic data", "persons", "implied_pop_thousands is back-calculated from rounded death rates. No NIR row"),
    "region_health_workers_2012_2023": ("current housing/preparedness data", "persons", "Public health staff only. Not emergency responders. No NIR row"),
    "region_health_infra_2006_2024": ("current housing/preparedness data", "facilities and beds", "Not evacuation or rescue capacity. No NIR row"),
    "dpwh_contracts_2016_2026": ("annual fiscal data", "PHP", "Contracts, not shelter capacity or damage. No BARMM evacuation contracts"),
    "lgu_ldrrmf_2018_2025": ("annual fiscal data", "nominal PHP", "LGU-level appropriations and spending. BARMM absent in 2018 and 2021; fewer LGUs in early years; NIR named only in 2025; Barili, Cebu 2022 (PHP 8.29B) looks like a data error"),
    "open_budget_gaa_2020_2026": ("annual fiscal data", "thousand PHP and PHP", "Disaster funds are nearly all Central/Nationwide or head office (NCR), so not attributable to regions"),
    "ndrrmf_releases": ("annual fiscal data", "nominal PHP", "Releases, not appropriations: must not be mixed with approved funding"),
    "aid_validation": ("historical disaster impact data", "mixed", "Validation only"),
    "base_inc_data": ("historical event data", "rainfall in mm (unit not stated in README), % of housing units", "39 selected storms, 2006-2020. README has no data dictionary. Not tracked in git"),
}


def supports(path: str, feas: pd.DataFrame) -> list[str]:
    return feas.loc[feas.dataset == path, "indicator_id"].tolist()


def unit_hints(cols: list[str]) -> dict[str, str]:
    return {c: next(u for s, u in SUFFIX_UNITS.items() if c.endswith(s)) for c in cols
            if any(c.endswith(s) for s in SUFFIX_UNITS)}


def describe(path: Path, feas: pd.DataFrame) -> dict:
    df = pd.read_csv(path, low_memory=False) if path.suffix == ".csv" else pd.read_parquet(path)
    cols = [str(c) for c in df.columns]
    df.columns = cols
    # Row ids would hide repeats
    body = df.drop(columns=[c for c in cols if c in ("gaa_row_id", "Unnamed: 0")])
    if "geometry" in body:
        body["geometry"] = body.geometry.map(bytes)
    time = [c for c in cols if TIME.search(c)]
    coverage = {}
    for c in time:
        v = df[c].dropna()
        if len(v) and c in ("fiscal_year", "year", "season", "event_year", "election_year", "iso_time", "saro_date"):
            coverage[c] = [str(v.min()), str(v.max())]
    if "typhoon" in df:
        y = df.typhoon.str[-4:]
        coverage["typhoon"] = [y.min(), y.max()]
    rel = path.relative_to(ROOT).as_posix()
    kind, unit, limit = NOTES.get(path.stem, (None, None, None))
    used = supports(rel, feas)
    nulls = df.isna().sum()
    return {
        "name": path.stem, "file": rel, "format": path.suffix[1:], "bytes": path.stat().st_size, "sha256": sha256(path),
        "records": len(df), "columns": {c: str(t) for c, t in df.dtypes.items()},
        "geographic_columns": [c for c in cols if GEO.search(c)], "time_columns": time, "coverage": coverage,
        "temporal_class": kind, "unit_note": unit, "unit_by_column_suffix": unit_hints(cols),
        "missing_by_column": {c: int(n) for c, n in nulls.items() if n},
        "duplicate_rows": int(pd.util.hash_pandas_object(body, index=False).duplicated().sum()),
        "known_limitations": limit, "supports_indicators": used,
        "relevance": "indicator source" if used else "context or funding" if kind else "not relevant to this model",
    }


def redcross_by_region() -> pd.DataFrame:
    """How much of each region the 510 file covers, mapped by province so that NIR is separate."""
    d = pd.read_csv(REDCROSS, low_memory=False)
    prov = pd.read_csv(REFERENCE / "province_region.csv", dtype=str)
    region = dict(zip(prov.province_pcode.str[-2:], prov.region_psgc))
    # Codes from before later boundary changes
    region.update({"38": "1900000000",   # undivided Maguindanao
                   "98": "1900000000"})  # Cotabato City
    d["region_psgc"] = d.Mun_Code.str[4:6].map(region)
    if d.region_psgc.isna().any():
        raise ValueError("unmapped 510 province codes")
    m = d.drop_duplicates("Mun_Code")
    g = m.groupby("region_psgc").agg(
        municipalities=("Mun_Code", "size"), housing_units=("VUL_Housing_Units", "sum"),
        municipalities_with_10_or_fewer_housing_units=("VUL_Housing_Units", lambda x: int((x <= 10).sum())),
        municipalities_without_population=("Population(2020 Census)", lambda x: int(x.isna().sum())))
    g["storms"] = d.groupby("region_psgc").typhoon.nunique()
    return dim_region()[["region_psgc", "region_short"]].merge(g.reset_index(), on="region_psgc", how="left")


def factor_outlook(feas: pd.DataFrame, landlocked: list[str]) -> list[dict]:
    """Best possible coverage per factor, counting every derivable or partially derivable indicator."""
    out = []
    for factor, g in feas.groupby("factor_id"):
        if g.weight.sum() != 100:
            raise ValueError(f"factor {factor} weights do not sum to 100")
        for scenario in ("status_clean_only", "status_with_510"):
            ok = g[g[scenario] != "unavailable"]
            covered = int(ok.weight.sum())
            row = {"factor_id": factor, "scenario": scenario.removeprefix("status_"),
                   "indicators_possible": ok.indicator_id.tolist(), "best_coverage_pct": covered,
                   "can_reach_threshold": covered >= THRESHOLD}
            if factor == "A":  # surge does not apply inland
                inland = ok[ok.indicator_id != "A4"].weight.sum()
                row["landlocked_regions"] = landlocked
                row["landlocked_coverage_pct"] = round(100 * inland / 75, 1)
                row["landlocked_can_reach_threshold"] = bool(inland * 100 >= THRESHOLD * 75)
            out.append(row)
    return out


def landlocked_regions() -> list[str]:
    cov = pd.read_csv(REFERENCE / "noah_coverage.csv", dtype=str)
    prov = pd.read_csv(REFERENCE / "province_region.csv", dtype=str)
    s = cov[cov.hazard == "surge4"].drop(columns=["region_psgc"], errors="ignore").merge(prov, on="province_pcode")
    inland = s.groupby("region_psgc").status.agg(lambda x: (x == "not_applicable").all())
    short = dim_region().set_index("region_psgc").region_short
    return [short[c] for c in inland[inland].index]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    feas = pd.read_csv(FEASIBILITY, keep_default_na=False)
    paths = sorted(p for p in DATA.rglob("*parquet") if not {"raw", "interim"} & set(p.relative_to(DATA).parts))
    inventory = []
    for p in [*paths, *([REDCROSS] if REDCROSS.exists() else [])]:
        print(" ", p.relative_to(ROOT).as_posix(), flush=True)
        inventory.append(describe(p, feas))
    outlook = factor_outlook(feas, landlocked_regions())
    empty = sorted({r["factor_id"] for r in outlook if not r["indicators_possible"]
                    and all(not q["indicators_possible"] for q in outlook if q["factor_id"] == r["factor_id"])})
    report = {"schema_version": "0.1.0", "phase": 0, "coverage_threshold_pct": THRESHOLD,
              "decision": "stop" if empty else "continue", "factors_with_no_derivable_indicator": empty,
              "factor_outlook": outlook, "indicators": feas.to_dict("records")}
    for name, obj in {"data_inventory.json": inventory, "feasibility.json": report}.items():
        (OUT / name).write_text(json.dumps(obj, indent=2, ensure_ascii=False), encoding="utf-8")
    feas.to_csv(OUT / "feasibility.csv", index=False)
    if REDCROSS.exists():
        redcross_by_region().to_csv(OUT / "redcross510_coverage.csv", index=False)
    print(f"{len(inventory)} datasets. Decision: {report['decision']} {empty}")
    print(pd.DataFrame(outlook).to_string())


if __name__ == "__main__":
    main()
