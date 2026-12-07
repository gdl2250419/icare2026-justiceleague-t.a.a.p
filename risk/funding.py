"""Descriptive comparison of approved LGU disaster funds (LDRRMF appropriations) with priority. Never enters the score."""
import math

import pandas as pd

from etl.config import DATA
from etl.regions import dim_region, to_psgc_region

SOURCE = DATA / "LGF" / "LDRRMF" / "lgu_ldrrmf_2018_2025.parquet"
AMOUNT = "TOTAL | Budget Appropriation"
LGU = ["PROVINCE", "LGU NAME", "lgu_type"]


def load(outlier_ratio: float) -> tuple[pd.DataFrame, pd.DataFrame]:
    """LGU rows mapped to current regions by province, and the rows left out."""
    d = pd.read_parquet(SOURCE)
    d["lgu_type"] = d["LGU TYPE"].fillna(d["LGU CODE"])  # the 2021 file labels the type column wrongly
    if d.duplicated(["fiscal_year", "REGION", *LGU]).any():
        raise ValueError("Repeated LGU rows in the LDRRMF file")
    d["region_psgc"] = d.PROVINCE.map({p: to_psgc_region(province=p) for p in d.PROVINCE.unique()})
    d["amount"] = d[AMOUNT].astype(float)
    typical = d.amount.where(d.amount > 0).groupby([d[c] for c in LGU]).transform("median")
    d["reason"] = None
    d.loc[d.amount == 0, "reason"] = "Zero appropriation: treated as not reported"
    d.loc[d.amount > outlier_ratio * typical, "reason"] = f"Over {outlier_ratio} times this LGU's median year: likely an encoding error"
    left_out = d.loc[d.reason.notna(), ["fiscal_year", "region_psgc", *LGU, "amount", "reason"]]
    return d[d.reason.isna()], left_out


def low_funded(per_family: pd.Series, share: list[int], min_regions: int) -> pd.Series | None:
    """True for the lowest third (ties at the cutoff included). None if too few regions have a value."""
    v = per_family.dropna().sort_values()
    if len(v) < min_regions:
        return None
    k = math.ceil(len(v) * share[0] / share[1])
    return per_family <= v.iloc[k - 1]


def compare(regions: pd.DataFrame, families: pd.Series, exposed: pd.Series, cfg: dict) -> tuple[pd.DataFrame, pd.DataFrame]:
    f = cfg["funding"]
    d, left_out = load(f["outlier_ratio"])
    per_year = d.groupby(["fiscal_year", "region_psgc"]).agg(amount=("amount", "sum"), n=("amount", "size"))
    expected = per_year.n.groupby("region_psgc").max()  # the fullest year on record
    names = dim_region().set_index("region_psgc").region_name
    priority = regions.set_index("region_psgc")
    rows = []
    for year in sorted(d.fiscal_year.unique()):
        y = per_year.xs(year).reindex(names.index)
        per_family = y.amount / families.reindex(names.index)
        low = low_funded(per_family, f["low_share"], f["min_regions"])
        for code in names.index:
            p, missing = priority.loc[code], pd.isna(y.amount[code])
            n = 0 if missing else int(y.n[code])
            status = "funding_missing" if missing else "not_assessable" if low is None else \
                "compared" if p.calculation_status == "definitive" else "priority_unclassified"
            is_low = None if missing or low is None else bool(low[code])
            warnings = []
            if n and n < 0.95 * expected[code]:
                warnings.append(f"Only {n} of {expected[code]} LGUs have a usable amount, so the total is understated")
            if year != 2023 and not missing:
                warnings.append(f"Number of families is for 2023, not {year}")
            out = left_out[(left_out.fiscal_year == year) & (left_out.region_psgc == code) & (left_out.amount > 0)]
            warnings += [f"{name}: PHP {a:,.0f} left out as a likely encoding error" for name, a in zip(out["LGU NAME"], out.amount)]
            rows.append({
                "region_psgc": code, "region_name": names[code], "fiscal_year": int(year),
                "approved_funding_php": None if missing else float(y.amount[code]), "price_basis": "nominal",
                "funding_source": "LGU own budgets",
                "program_category": "Local Disaster Risk Reduction and Management Fund (70% and 30% parts)",
                "funding_scope": "lgu_level_appropriation",
                "regional_attribution_status": "missing" if missing else "attributed_by_province",
                "lgus_reporting": n, "lgus_expected": int(expected[code]),
                "funding_per_family_php": None if missing else float(per_family[code]),
                "families": float(families[code]), "family_reference_year": 2023,
                "funding_per_exposed_family_php": None if missing or exposed[code] <= 0 else float(y.amount[code] / exposed[code]),
                "exposed_families_per_year": float(exposed[code]),
                "priority_score": p.priority_score, "priority_classification": p.priority_classification,
                "relative_funding_status": status, "relatively_low_funded": is_low,
                "relatively_low_funded_high_priority":
                    bool(is_low and p.priority_classification == "High Priority") if status == "compared" else None,
                "warnings": warnings})
    return pd.DataFrame(rows), left_out
