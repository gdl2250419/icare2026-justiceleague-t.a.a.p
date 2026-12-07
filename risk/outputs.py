"""Write versioned JSON and CSV files for the front end, with a JSON Schema for each."""
import json
import math
from pathlib import Path

import jsonschema
import pandas as pd

VOLATILE = ["calculation_timestamp"]
STR, NUM, BOOL, INT = {"type": "string"}, {"type": "number"}, {"type": "boolean"}, {"type": "integer"}
SCORE = {"type": "number", "minimum": 0, "maximum": 100}
REGION = {"type": "string", "pattern": "^[0-9]{10}$"}
STRINGS = {"type": "array", "items": STR}


def opt(s: dict) -> dict:
    return {"anyOf": [s, {"type": "null"}]}


def enum(*v: str) -> dict:
    return {"type": "string", "enum": list(v)}


CLASSES = enum("High Priority", "Moderate Priority", "Lower Priority", "Unclassified")
ROWS = {
    "regional_priority": {
        "region_psgc": REGION, "region_name": STR, "region_short": STR,
        "assessment_period_start": STR, "assessment_period_end": STR,
        "priority_score": opt(SCORE), "priority_rank": opt(INT), "priority_classification": CLASSES,
        "calculation_status": enum("definitive", "provisional"), "data_completeness_pct": SCORE,
        "missing_indicators": STRINGS, "insufficient_factors": STRINGS, "partial_weighted_points": SCORE,
        "available_factor_weight_share": {"type": "number", "minimum": 0, "maximum": 1},
        "score_if_missing_factors_lowest": SCORE, "score_if_missing_factors_highest": SCORE,
        "method_sensitive": opt(BOOL), "largest_rank_shift": opt(INT),
        "share_of_variants_with_class_change_pct": opt(SCORE), "warnings": STRINGS},
    "factor_results": {
        "region_psgc": REGION, "factor_id": STR, "factor_name": STR, "factor_score": opt(SCORE),
        "factor_score_unsupported": opt(SCORE), "factor_weight_points": NUM, "factor_weight_pct": SCORE,
        "coverage_of_original_weight": SCORE, "coverage_of_applicable_weight": SCORE,
        "status": enum("calculated", "calculated_reduced_coverage", "insufficient", "unavailable")},
    "indicator_results": {
        "region_psgc": REGION, "indicator_id": STR, "indicator_name": STR, "factor_id": STR, "raw_value": opt(NUM), "unit": STR,
        "normalized_score": opt(SCORE), "direction_of_risk": enum("higher_is_riskier", "lower_is_riskier"),
        "original_weight": NUM, "adjusted_weight": opt(NUM),
        "availability_status": enum("available", "missing", "not_applicable", "insufficient_n", "non_discriminating"),
        "reference_period": STR, "source_dataset": STR, "transformation_method": STR, "warnings": STRINGS},
    "funding_comparison": {
        "region_psgc": REGION, "region_name": STR, "fiscal_year": INT, "approved_funding_php": opt(NUM), "price_basis": STR,
        "funding_source": STR, "program_category": STR, "funding_scope": STR,
        "regional_attribution_status": enum("attributed_by_province", "missing"), "lgus_reporting": INT, "lgus_expected": INT,
        "funding_per_family_php": opt(NUM), "families": NUM, "family_reference_year": INT,
        "funding_per_exposed_family_php": opt(NUM), "exposed_families_per_year": NUM,
        "priority_score": opt(SCORE), "priority_classification": CLASSES,
        "relative_funding_status": enum("compared", "priority_unclassified", "funding_unattributed", "funding_missing", "not_assessable"),
        "relatively_low_funded": opt(BOOL), "relatively_low_funded_high_priority": opt(BOOL), "warnings": STRINGS},
}
HEADER = {"schema_version": STR, "model_version": STR, "calculation_timestamp": STR}


def schema(name: str) -> dict:
    props = dict(HEADER)
    if name in ROWS:
        row = {"type": "object", "properties": ROWS[name], "required": list(ROWS[name]), "additionalProperties": False}
        props["data"] = {"type": "array", "items": row, "minItems": 18}
    else:
        props["data"] = {"type": "object"}
    return {"$schema": "https://json-schema.org/draft/2020-12/schema", "title": name, "type": "object",
            "properties": props, "required": list(props), "additionalProperties": False}


def plain(x):
    """Numbers stay numbers, and anything missing becomes null."""
    if isinstance(x, dict):
        return {str(k): plain(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [plain(v) for v in x]
    if x is None or x is pd.NA or x is pd.NaT:
        return None
    if hasattr(x, "item"):
        x = x.item()
    if isinstance(x, float) and math.isnan(x):
        return None
    if isinstance(x, float) and x.is_integer() and abs(x) < 2**53:
        return int(x)  # pandas turns integer columns with gaps into floats
    return x


def write(folder: Path, name: str, data, header: dict) -> None:
    rows = data.to_dict("records") if isinstance(data, pd.DataFrame) else data
    if name in ROWS:
        rows = [{k: r[k] for k in ROWS[name]} for r in rows]
    doc = {**header, "data": plain(rows)}
    sch = schema(name)
    jsonschema.validate(doc, sch)
    (folder / "schemas").mkdir(parents=True, exist_ok=True)
    (folder / "schemas" / f"{name}.schema.json").write_text(json.dumps(sch, indent=2), encoding="utf-8")
    (folder / f"{name}.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    if name in ROWS:
        flat = pd.DataFrame([{k: "; ".join(v) if isinstance(v, list) else v for k, v in r.items()} for r in doc["data"]], dtype=object)
        flat.insert(0, "model_version", header["model_version"])
        flat.insert(0, "schema_version", header["schema_version"])
        flat.to_csv(folder / f"{name}.csv", index=False, lineterminator="\n")
