"""Scoring: normalisation, factor scores, overall score, classification. Pure functions, no file access."""
from fractions import Fraction

import numpy as np
import pandas as pd


def percentile(x: pd.Series) -> pd.Series:
    """0-100 by average rank: the lowest value scores 0, the highest 100."""
    return 100 * (x.rank(method="average") - 1) / (x.count() - 1)


def robust(x: pd.Series) -> pd.Series:
    """Median/IQR scaling, then stretched to 0-100."""
    iqr = x.quantile(0.75) - x.quantile(0.25)
    if iqr == 0:
        return x * np.nan
    z = (x - x.median()) / iqr
    return 100 * (z - z.min()) / (z.max() - z.min())


METHODS = {"percentile_rank": percentile, "robust_median_iqr": robust}


def normalise(x: pd.Series, higher_is_riskier: bool, method: str, min_n: int) -> tuple[pd.Series, str]:
    """Score one indicator among the regions that have a value. The status says why a column is unusable."""
    x = x.astype(float)
    if (np.isinf(x) | (x < 0)).any():
        raise ValueError(f"{x.name}: negative or infinite value")
    valid = x.dropna()
    blank = pd.Series(np.nan, index=x.index)
    if len(valid) < min_n:
        return blank, "insufficient_n"
    if valid.nunique() == 1:
        return blank, "non_discriminating"
    score = METHODS[method](valid)
    if score.isna().all():
        return blank, "non_discriminating"
    return (score if higher_is_riskier else 100 - score).reindex(x.index), "ok"


def classify(score: float, thresholds: dict) -> str:
    if score is None or not np.isfinite(score) or not 0 <= score <= 100:
        raise ValueError(f"Score {score} cannot be classified")
    for name, low in sorted(thresholds.items(), key=lambda kv: -kv[1]):
        if score >= low:
            return name
    raise ValueError(f"No class for {score}")


def score(raw: pd.DataFrame, applicable: pd.DataFrame, cfg: dict) -> dict[str, pd.DataFrame]:
    """Score every region. Weights may be int or Fraction; coverage is compared exactly."""
    ind, fac = cfg["indicators"], cfg["factors"]
    threshold = Fraction(cfg["coverage_threshold_pct"], 100)
    norm, column_status = {}, {}
    for i, c in ind.items():
        norm[i], column_status[i] = normalise(raw[i].where(applicable[i]), c["higher_is_riskier"], cfg["normalization"],
                                              cfg["min_regions_for_ranking"])
    norm = pd.DataFrame(norm)

    factor_rows, indicator_rows = [], []
    for region in raw.index:
        for f in fac:
            members = {i: Fraction(c["weight"]) for i, c in ind.items() if c["factor"] == f}
            app = {i: w for i, w in members.items() if applicable.at[region, i]}
            have = {i: w for i, w in app.items() if pd.notna(norm.at[region, i])}
            total_app, total_have = sum(app.values()), sum(have.values())
            coverage = total_have / total_app if total_app else Fraction(0)
            value = float(sum(float(w) * norm.at[region, i] for i, w in have.items()) / float(total_have)) if have else None
            passed = bool(have) and coverage >= threshold
            status = "unavailable" if not have else "insufficient" if not passed else \
                "calculated" if coverage == 1 else "calculated_reduced_coverage"
            factor_rows.append({
                "region_psgc": region, "factor_id": f, "factor_score": value if passed else None,
                "factor_score_unsupported": None if passed else value, "status": status,
                "coverage_of_applicable_weight": float(100 * coverage),
                "coverage_of_original_weight": float(100 * total_have / sum(members.values()))})
            for i, w in members.items():
                state = "not_applicable" if i not in app else "available" if i in have else \
                    "missing" if column_status[i] == "ok" else column_status[i]
                value_i = raw.at[region, i]
                indicator_rows.append({
                    "region_psgc": region, "indicator_id": i, "factor_id": f,
                    "raw_value": None if pd.isna(value_i) or i not in app else float(value_i),
                    "normalized_score": float(norm.at[region, i]) if i in have else None,
                    "original_weight": float(w), "adjusted_weight": float(100 * w / total_have) if i in have and passed else None,
                    "availability_status": state})
    factors, indicators = pd.DataFrame(factor_rows), pd.DataFrame(indicator_rows)

    weight = {f: Fraction(c["weight"]) for f, c in fac.items()}
    total = sum(weight.values())
    share = {f: float(w / total) for f, w in weight.items()}
    rows = []
    for region, g in factors.groupby("region_psgc", sort=True):
        s = g.set_index("factor_id").factor_score.astype(float)
        have = [f for f in fac if pd.notna(s[f])]
        points = float(sum(share[f] * s[f] for f in have))
        have_share = sum((weight[f] for f in have), Fraction(0)) / total
        complete = len(have) == len(fac) or (have and not cfg["require_all_factors_for_definitive"])
        value = min(points, 100.0) if complete else None
        rows.append({
            "region_psgc": region, "priority_score": value,
            "priority_classification": classify(value, cfg["thresholds"]) if complete else "Unclassified",
            "calculation_status": "definitive" if complete else "provisional",
            "partial_weighted_points": points, "available_factor_weight_share": float(have_share),
            # If the missing factors scored 0 or 100
            "score_if_missing_factors_lowest": points, "score_if_missing_factors_highest": points + 100 * float(1 - have_share),
            "insufficient_factors": [f for f in fac if f not in have]})
    regions = pd.DataFrame(rows)
    regions["priority_score"] = regions.priority_score.astype(float)
    regions["priority_rank"] = regions.priority_score.rank(ascending=False, method="min").astype("Int64")
    return {"regions": regions, "factors": factors, "indicators": indicators}
