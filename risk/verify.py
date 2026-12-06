"""Independent check of the published scores.

Plain Python on purpose: it reads only the output files and shares no code or configuration with risk/model.py.
"""
import csv
import json
from pathlib import Path

INTERNAL = {"A": {"A1": 20, "A2": 30, "A3": 25, "A4": 25}, "B": {"B1": 100}, "C": {"C1": 50, "C2": 50}, "D": {"D1": 100}}
FACTOR = {"A": 30, "B": 25, "C": 20, "D": 15}


def verify(folder: Path) -> dict:
    with open(folder / "indicator_results.csv", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    published = {r["region_psgc"]: r for r in json.loads((folder / "regional_priority.json").read_text(encoding="utf-8"))["data"]}
    raw = {(r["region_psgc"], r["indicator_id"]): float(r["raw_value"]) for r in rows if r["raw_value"] != ""}
    skip = {(r["region_psgc"], r["indicator_id"]) for r in rows if r["availability_status"] == "not_applicable"}

    def points(region, indicator):
        values = [v for (_, i), v in raw.items() if i == indicator]
        x = raw[region, indicator]
        below, equal = sum(v < x for v in values), sum(v == x for v in values)
        return 100 * (below + (equal - 1) / 2) / (len(values) - 1)

    worst, problems = 0.0, []
    for region, p in published.items():
        total, complete = 0.0, True
        for f, weights in INTERNAL.items():
            applies = {i: w for i, w in weights.items() if (region, i) not in skip}
            have = {i: w for i, w in applies.items() if (region, i) in raw}
            if not have or 100 * sum(have.values()) < 75 * sum(applies.values()):
                complete = False
                continue
            total += FACTOR[f] * sum(w * points(region, i) for i, w in have.items()) / sum(have.values())
        mine = total / 90
        label = "Unclassified" if not complete else \
            "High Priority" if mine >= 70 else "Moderate Priority" if mine >= 40 else "Lower Priority"
        gap = abs(mine - (p["priority_score"] if complete else p["partial_weighted_points"]))
        worst = max(worst, gap)
        if gap > 1e-9 or label != p["priority_classification"] or complete != (p["calculation_status"] == "definitive"):
            problems.append(region)
    return {"regions_checked": len(published), "largest_score_difference": worst, "problems": problems,
            "passed": len(published) == 18 and not problems}
