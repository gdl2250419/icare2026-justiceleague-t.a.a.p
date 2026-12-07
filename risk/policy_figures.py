"""Print the budget figures quoted in POLICY_BRIEF.md and README.md. Descriptive only: nothing here enters the risk score.

    python -m risk.policy_figures
"""
import pandas as pd

from etl.config import CLEAN
from etl.regions import dim_region
from risk.funding import LGU, load
from risk.run import load_config

YEARS = (2023, 2025)
PARTS = {"70%": "70% LDRRMF", "QRF": "30% QUICK RESPONSE FUND", "total": "TOTAL"}


def rates(d: pd.DataFrame, by: list[str]) -> pd.DataFrame:
    """Budget and reported spending in PHP billion, and spending as % of budget."""
    out = {}
    for name, column in PARTS.items():
        budget = d.groupby(by)[f"{column} | Budget Appropriation"].sum()
        spent = d.groupby(by)[f"{column} | Expenditures"].sum()
        out |= {f"{name} budget": budget / 1e9, f"{name} spent": spent / 1e9, f"{name} %": 100 * spent / budget}
    return pd.DataFrame(out).round(2)


def local_funds() -> None:
    d, _ = load(load_config()["funding"]["outlier_ratio"])  # same rows as the app's funding page
    names = dim_region().set_index("region_psgc").region_short
    d["region"] = d.region_psgc.map(names)
    print("Local funds by year\n", rates(d, ["fiscal_year"]).to_string())
    d = d[d.fiscal_year.between(*YEARS)]
    print(f"\nLocal funds, {YEARS[0]}-{YEARS[1]}, all regions\n", rates(d.assign(all="all"), ["all"]).to_string())
    print("\nBy region\n", rates(d, ["region"]).sort_values("70% %").to_string())

    lgu = rates(d, ["region", *LGU])
    print("\nLGUs:", len(lgu), "| median % of 70% part spent:", lgu["70% %"].median(),
          "| spent under half:", (lgu["70% %"] < 50).sum())
    raw = d.groupby(["region", *LGU])[[f"{PARTS['70%']} | Budget Appropriation", f"{PARTS['70%']} | Expenditures"]].sum()
    budget, spent = raw.iloc[:, 0], raw.iloc[:, 1]
    largest = budget.groupby("region").idxmax()
    rest = raw.drop(index=list(largest))
    share = 100 * rest.iloc[:, 1].groupby("region").sum() / rest.iloc[:, 0].groupby("region").sum()
    print("\n% of 70% part spent, without each region's largest LGU\n", share.sort_values().round(1).to_string())
    same = (d[f"{PARTS['70%']} | Budget Appropriation"] == d[f"{PARTS['70%']} | Expenditures"]).groupby(d.region).mean()
    print("\n% of rows where spending exactly equals budget: BARMM", round(100 * same["BARMM"]),
          "| median of other regions", round(100 * same.drop("BARMM").median()))


def national_fund() -> None:
    n = pd.read_parquet(CLEAN / "ndrrmf_releases.parquet")
    other = n[~n.is_qrf]
    print("\nNational releases, PHP billion: all", round(n.total_php.sum() / 1e9, 2), "| Quick Response Fund top-ups",
          round(n[n.is_qrf].total_php.sum() / 1e9, 2), "| other", round(other.total_php.sum() / 1e9, 2))
    print((other.groupby("phase").total_php.agg(["sum", "size"]).assign(sum=lambda x: (x["sum"] / 1e9).round(2))).to_string())
    odette = other[other.storms.fillna("").str.contains("Odette")]
    print("Releases naming Odette (landfall December 2021):", len(odette), "from", odette.saro_date.min(), "to", odette.saro_date.max())


if __name__ == "__main__":
    local_funds()
    national_fund()
