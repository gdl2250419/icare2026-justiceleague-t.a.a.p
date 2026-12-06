"""Build every risk output from data/clean.

    python -m risk.run
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from etl.config import CLEAN, DATA, REFERENCE, ROOT
from etl.io_utils import sha256
from etl.regions import dim_region
from risk import analysis, funding, outputs
from risk.indicators import derive, families_by_region
from risk.model import score
from risk.verify import verify

CONFIG = Path(__file__).with_name("config.json")
INPUTS = [
    *(CLEAN / n for n in ("storm_region_event.parquet", "storm_tracks_par.geoparquet", "geo_province.geoparquet", "hazard_region.parquet",
                          "poverty_region_year.parquet", "dromic_region_event.parquet", "redcross510_municipality.parquet",
                          "redcross510_storm_municipality.parquet")),
    *(REFERENCE / n for n in ("province_region.csv", "province_aliases.csv", "noah_coverage.csv")),
    DATA / "PSA/Poverty/Poverty_Thresholds_Incidence/subnational_poverty_incidence_2018_2023.parquet",
    DATA / "PSA/Poverty/Poverty_Magnitudes/subnational_poverty_magnitudes_2018_2023.parquet",
    funding.SOURCE,
]
INDICATOR_WARNINGS = {
    "A2": "Wind at the storm centre while within 100 km, not wind felt in the region",
    "A3": "Based on 39 selected storms. Several typhoons that crossed northern Luzon before 2012 are missing, "
          "so its rainfall may be understated",
    "A4": "Worst-case surge scenario, not a yearly likelihood",
    "B1": "Assumes families are spread evenly inside each province",
    "C2": "The census year is not stated in the source",
    "D1": "Odette (2021), Egay (2023), Kristine (2024) and all 2025 storms are missing, so regions they hit, "
          "such as Central Visayas and Caraga, are likely understated",
}
TRANSFORM = {
    "A1": "Count of distinct storms",
    "A2": "Highest storm peak; USA_WIND x 0.93",
    "A3": "Mean of each municipality's 3 wettest storms, averaged over housing units",
    "A4": "Medium plus high hazard area / mapped land area",
    "B1": "Sum over provinces: families x typhoon passes per year, by share of land within 50 km of the centre",
    "C1": "None",
    "C2": "Average of municipalities, weighted by housing units",
    "D1": "Houses destroyed in 510 (2006-2020) plus DROMIC (2021-2024), per 1,000 housing units",
}
NCR = "1300000000"


def load_config() -> dict:
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    for f in cfg["factors"]:
        if sum(i["weight"] for i in cfg["indicators"].values() if i["factor"] == f) != 100:
            raise ValueError(f"Indicator weights in factor {f} do not add up to 100")
    return cfg


def indicator_notes(r) -> list[str]:
    if r.availability_status == "not_applicable":
        return ["Not applicable: every province in this region is landlocked"]
    if r.availability_status == "missing":
        return ["Missing: the Red Cross 510 file covers only Siquijor in this region"]
    notes = [INDICATOR_WARNINGS[r.indicator_id]] if r.indicator_id in INDICATOR_WARNINGS else []
    if r.region_psgc == NCR and r.indicator_id in ("A3", "C2", "D1"):
        notes.append("The City of Manila has no housing data in the Red Cross 510 file, so it is left out")
    return notes


def region_notes(r) -> list[str]:
    notes = []
    if r.insufficient_factors:
        notes.append(f"Provisional: factors {', '.join(r.insufficient_factors)} lack data, so there is no score or class")
    if r.method_sensitive is True:
        notes.append("The class or rank changes under other reasonable choices. See the sensitivity results")
    return notes


def build(cfg: dict) -> dict:
    """All results as data, without writing files."""
    raw, applicable, alternatives, support = derive(cfg)
    res = score(raw, applicable, cfg)
    runs, stability = analysis.sensitivity(raw, applicable, cfg, alternatives)
    names = dim_region().set_index("region_psgc")
    total = sum(f["weight"] for f in cfg["factors"].values())

    ind = res["indicators"]
    for column, key in {"indicator_name": "name", "unit": "unit", "reference_period": "reference_period", "source_dataset": "source"}.items():
        ind[column] = [cfg["indicators"][i][key] for i in ind.indicator_id]
    ind["direction_of_risk"] = ["higher_is_riskier" if cfg["indicators"][i]["higher_is_riskier"] else "lower_is_riskier" for i in ind.indicator_id]
    ind["transformation_method"] = ind.indicator_id.map(TRANSFORM)
    ind["warnings"] = [indicator_notes(r) for r in ind.itertuples()]

    fac = res["factors"]
    fac["factor_name"] = [cfg["factors"][f]["name"] for f in fac.factor_id]
    fac["factor_weight_points"] = [cfg["factors"][f]["weight"] for f in fac.factor_id]
    fac["factor_weight_pct"] = 100 * fac.factor_weight_points / total

    reg = res["regions"].merge(stability, on="region_psgc", validate="one_to_one")
    reg["region_name"], reg["region_short"] = reg.region_psgc.map(names.region_name), reg.region_psgc.map(names.region_short)
    reg["assessment_period_start"], reg["assessment_period_end"] = cfg["assessment_period"]
    gaps = ind[~ind.availability_status.isin(["available", "not_applicable"])].groupby("region_psgc").indicator_id.agg(list)
    reg["missing_indicators"] = [gaps.get(c, []) for c in reg.region_psgc]
    cover = (fac.factor_weight_points * fac.coverage_of_applicable_weight).groupby(fac.region_psgc).sum() / total
    reg["data_completeness_pct"] = reg.region_psgc.map(cover)
    reg["warnings"] = [region_notes(r) for r in reg.itertuples()]

    fund, left_out = funding.compare(reg, families_by_region(), raw.B1, cfg)
    base = reg.set_index("region_psgc").priority_score
    pairs = []
    for (a, b), why in analysis.PAIRS.items():
        merged = analysis.combined_pair(raw, applicable, cfg, a, b)
        pairs.append({"pair": [a, b], "overlap": why,
                      "largest_score_change_if_merged": None if merged is None else float((merged - base).abs().max())})
    quality = {
        "indicator_coverage": {i: {"regions_with_value": int(raw[i].notna().sum()), "not_applicable": int((~applicable[i]).sum())}
                               for i in raw},
        "skewness": {i: float(raw[i].skew()) for i in raw},
        "supporting_figures": support.to_dict("records"),
        "correlations": analysis.correlations(raw),
        "overlapping_pairs": pairs,
        "sensitivity": {"rule": f"method_sensitive if the class changes, or the rank moves by {analysis.RANK_SHIFT} or more, in any variant",
                        "by_region": stability.to_dict("records"), "variants": runs},
        "funding_rows_left_out": left_out.to_dict("records"),
        "redcross510_checks": json.loads((CLEAN / "redcross510_quality.json").read_text(encoding="utf-8")),
        "unavailable_indicators": cfg["removed_from_spec_2_0"],
        "limitations": [
            "Scores rank regions against each other. They are not probabilities",
            "Completeness says how much of the model had data, not how certain the result is",
            "Preparedness is not measured at all",
            "Family totals are implied by PSA's rounded poverty figures, so they are approximate",
            *INDICATOR_WARNINGS.values()]}
    return {"regional_priority": reg, "factor_results": fac, "indicator_results": ind, "funding_comparison": fund,
            "validation_report": quality}


def methodology(cfg: dict) -> dict:
    total = sum(f["weight"] for f in cfg["factors"].values())
    points = " + ".join(f"{c['weight']}*{f}" for f, c in cfg["factors"].items())
    return {**cfg, "formula": f"priority_score = ({points}) / {total}",
            "factor_weight_pct": {f: 100 * c["weight"] / total for f, c in cfg["factors"].items()},
            "normalization_formula": "100 * (average rank - 1) / (n - 1), among regions with a value",
            "geographic_reference": "PSGC, 18 regions including NIR. Sulu is in BARMM",
            "funding_method": "LGU disaster fund appropriations per family. Relatively low-funded means the lowest third of regions "
                              "in that fiscal year. It describes the figures and does not measure need",
            "volatile_fields": outputs.VOLATILE,
            "inputs": {p.relative_to(ROOT).as_posix(): sha256(p) for p in INPUTS}}


def main(folder: Path | None = None) -> Path:
    cfg = load_config()
    folder = folder or ROOT / "outputs" / "typhoon_risk" / f"v{cfg['model_version']}"
    folder.mkdir(parents=True, exist_ok=True)
    header = {"schema_version": cfg["schema_version"], "model_version": cfg["model_version"],
              "calculation_timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    res = build(cfg)
    report = res.pop("validation_report")
    for name, df in res.items():
        outputs.write(folder, name, df, header)
    outputs.write(folder, "methodology", methodology(cfg), header)
    report["independent_verification"] = check = verify(folder)
    outputs.write(folder, "validation_report", report, header)
    if not check["passed"]:
        raise SystemExit(f"Independent verification failed: {check}")
    cols = ["region_short", "priority_score", "priority_classification", "priority_rank", "largest_rank_shift",
            "share_of_variants_with_class_change_pct"]
    print(res["regional_priority"].sort_values("priority_score", ascending=False)[cols].round(1).to_string(index=False))
    print("independent verification:", check)
    return folder


if __name__ == "__main__":
    main()
