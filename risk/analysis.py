"""Correlation audit and sensitivity analysis. Every variant runs beside the baseline and never replaces it."""
import copy
from fractions import Fraction

import numpy as np
import pandas as pd

from risk.model import score

PAIRS = {
    ("A1", "B1"): "Both use storm tracks. B1 also depends on how many families live there",
    ("A3", "B1"): "Populous regions are also the wetter ones in the 510 storms",
    ("A2", "D1"): "Stronger storms destroy more houses: a hazard and its result",
    ("A1", "D1"): "More storms, more chances of damage",
    ("C1", "C2"): "Poor families are more likely to live in weak houses",
    ("B1", "C2"): "Opposite directions: populous regions have stronger housing",
}
RANK_SHIFT = 3


def correlations(raw: pd.DataFrame, min_n: int = 10) -> list[dict]:
    cols, out = list(raw), []
    for x, a in enumerate(cols):
        for b in cols[x + 1:]:
            v = raw[[a, b]].dropna()
            enough = len(v) >= min_n
            out.append({"pair": [a, b], "n": len(v),
                        "spearman": float(v[a].rank().corr(v[b].rank())) if enough else None,
                        "pearson": float(v[a].corr(v[b])) if enough else None,
                        "flagged": (a, b) in PAIRS, "overlap": PAIRS.get((a, b))})
    return out


def shifted(weights: dict, key: str, by: int) -> dict[str, Fraction] | None:
    """Move one weight by `by` points of 100 and rescale the others in proportion."""
    total = sum(weights.values())
    w = {k: Fraction(100 * v, total) for k, v in weights.items()}
    new = w[key] + by
    if not 0 <= new <= 100:
        return None
    rest = 100 - w[key]
    return {k: new if k == key else v * (100 - new) / rest for k, v in w.items()}


def variants(raw: pd.DataFrame, cfg: dict, alternatives: dict):
    """Yield (group, name, raw, cfg)."""
    ind, fac = cfg["indicators"], cfg["factors"]

    def with_weights(kind, weights):
        c = copy.deepcopy(cfg)
        for k, w in weights.items():
            c[kind][k]["weight"] = w
        return c

    for f in fac:
        members = {i: c["weight"] for i, c in ind.items() if c["factor"] == f}
        if len(members) < 2:
            continue
        for i in members:
            for by in (10, -10):
                w = shifted(members, i, by)
                if w:
                    yield "indicator weights", f"{i} weight {by:+d} points", raw, with_weights("indicators", w)
        yield "indicator weights", f"Equal weights in factor {f}", raw, with_weights("indicators", dict.fromkeys(members, 1))
        for i in members:
            yield "drop an indicator", f"Without {i}", raw.assign(**{i: np.nan}), cfg
    base = {f: c["weight"] for f, c in fac.items()}
    for f in fac:
        for by in (5, -5):
            yield "factor weights", f"Factor {f} weight {by:+d} points", raw, with_weights("factors", shifted(base, f, by))
        yield "drop a factor", f"Model without factor {f}", raw, {
            **cfg, "factors": {k: v for k, v in fac.items() if k != f},
            "indicators": {k: v for k, v in ind.items() if v["factor"] != f}}
    yield "factor weights", "Equal factor weights", raw, with_weights("factors", dict.fromkeys(fac, 1))

    robust = {**cfg, "normalization": "robust_median_iqr"}
    yield "normalization", "Median/IQR scaling", raw, robust
    skewed = [i for i in raw if raw[i].skew() > 1]
    yield "outliers", f"Median/IQR scaling with logs of {', '.join(skewed)}", \
        raw.assign(**{i: np.log1p(raw[i]) for i in skewed}), robust
    yield "outliers", "Median/IQR scaling, capped at the 5th and 95th percentiles", \
        raw.clip(raw.quantile(0.05), raw.quantile(0.95), axis=1), robust
    for name, (i, values) in alternatives.items():
        yield "definition", name, raw.assign(**{i: values.where(raw[i].notna())}), cfg


def combined_pair(raw: pd.DataFrame, applicable: pd.DataFrame, cfg: dict, a: str, b: str) -> pd.Series | None:
    """Scores if two overlapping indicators of one factor are merged into one with their joint weight."""
    if cfg["indicators"][a]["factor"] != cfg["indicators"][b]["factor"]:
        return None
    c = copy.deepcopy(cfg)
    c["indicators"][a]["weight"] += c["indicators"].pop(b)["weight"]
    both = raw[a].rank(pct=True) + raw[b].rank(pct=True)
    return score(raw.assign(**{a: both}), applicable, c)["regions"].set_index("region_psgc").priority_score


def sensitivity(raw: pd.DataFrame, applicable: pd.DataFrame, cfg: dict, alternatives: dict) -> tuple[list, pd.DataFrame]:
    base = score(raw, applicable, cfg)["regions"].set_index("region_psgc")
    runs = []
    for group, name, r, c in variants(raw, cfg, alternatives):
        v = score(r, applicable, c)["regions"].set_index("region_psgc")
        # Ranks are compared among regions scored in both, so a region dropping out moves nobody
        both = base.priority_score.notna() & v.priority_score.notna()
        run = {"group": group, "variant": name, "regions_scored": int(v.priority_score.notna().sum())}
        if both.sum() < 2:
            runs.append({**run, "status": "not_testable", "rank_correlation_with_baseline": None, "results": []})
            continue
        b_rank = base.priority_score[both].rank(ascending=False, method="min")
        v_rank = v.priority_score[both].rank(ascending=False, method="min")
        runs.append({**run, "status": "tested", "rank_correlation_with_baseline": float(b_rank.corr(v_rank)), "results": [
            {"region_psgc": k, "score_change": float(v.priority_score[k] - base.priority_score[k]),
             "rank_change": int(v_rank[k] - b_rank[k]), "classification": v.priority_classification[k],
             "classification_changed": bool(v.priority_classification[k] != base.priority_classification[k])}
            for k in b_rank.index]})
    long = pd.DataFrame([{"variant": x["variant"], **y} for x in runs for y in x["results"]])
    rows = []
    for code in base.index:
        g = long[long.region_psgc == code]
        if g.empty:
            rows.append({"region_psgc": code, "variants_tested": 0, "variants_with_class_change": None,
                         "share_of_variants_with_class_change_pct": None, "largest_rank_shift": None, "method_sensitive": None})
            continue
        shift = int(g.rank_change.abs().max())
        rows.append({"region_psgc": code, "variants_tested": len(g),
                     "variants_with_class_change": int(g.classification_changed.sum()),
                     "share_of_variants_with_class_change_pct": float(100 * g.classification_changed.mean()),
                     "largest_rank_shift": shift, "method_sensitive": bool(g.classification_changed.any() or shift >= RANK_SHIFT)})
    return runs, pd.DataFrame(rows)
