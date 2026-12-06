"""Step 9: the final table, one row per region. Cleaned features only: no index, scaling or ranking."""
import pandas as pd

from etl.config import CLEAN, POVERTY_YEAR, SEASON_MAX, SEASON_MIN, TYPHOON_KT
from etl.io_utils import write_clean
from etl.regions import complete_regions, dim_region
from etl.s05_dromic import OUTPUT as DROMIC_COLUMNS


def poverty() -> pd.DataFrame:
    df = pd.read_parquet(CLEAN / "poverty_region_year.parquet")
    df = df[df.year == POVERTY_YEAR].set_index("region_psgc")
    cols = ["fam_pov_pct", "fam_pov_cv_pct", "fam_pov_ci_low", "fam_pov_ci_high", "poor_fam_k"]
    return df[cols].add_suffix(f"_{POVERTY_YEAR}").reset_index()


def storms() -> pd.DataFrame:
    df = pd.read_parquet(CLEAN / "storm_region_event.parquet")
    df["typhoon"] = df.max_center_wind_10min_kt >= TYPHOON_KT
    period = f"{SEASON_MIN}_{SEASON_MAX}"
    out = complete_regions(df.groupby("region_psgc").agg(**{
        f"n_storms_100km_{period}": ("sid", "nunique"),
        f"n_storms_crossing_{period}": ("crossed", "sum"),
        f"n_typhoons_100km_{period}": ("typhoon", "sum"),
        "max_center_wind_10min_kt": ("max_center_wind_10min_kt", "max"),
    }).reset_index())
    counts = [c for c in out if c.startswith("n_")]
    out[counts] = out[counts].fillna(0).astype("int32")
    return out


def hazards() -> pd.DataFrame:
    df = pd.read_parquet(CLEAN / "hazard_region.parquet")
    wide = df.pivot(index=["hazard", "region_psgc", "mapped_km2", "mapped_pct"], columns="hazard_class",
                    values="area_km2").reset_index()
    out = dim_region()[["region_psgc"]]
    for layer, short in {"flood100": "flood", "surge4": "surge"}.items():
        h = wide[wide.hazard == layer]
        out = complete_regions(out.merge(pd.DataFrame({
            "region_psgc": h.region_psgc, f"{layer}_med_km2": h.medium, f"{layer}_high_km2": h.high,
            f"{layer}_medhigh_pct": 100 * (h.medium + h.high) / h.mapped_km2, f"{short}_mapped_pct": h.mapped_pct,
        }), on="region_psgc", validate="one_to_one"))
    return out


def dromic() -> pd.DataFrame:
    df = pd.read_parquet(CLEAN / "dromic_region_event.parquet")
    g = df.groupby("region_psgc")
    out = g[DROMIC_COLUMNS].sum(min_count=1)
    out.insert(0, "n_dromic_reports", g.report_id.nunique())
    out = complete_regions(out.reset_index())
    # A region in none of the reports has no recorded impact in this set of events
    absent = out.n_dromic_reports.isna()
    out.loc[absent, ["n_dromic_reports", *DROMIC_COLUMNS]] = 0
    out["n_dromic_reports"] = out.n_dromic_reports.astype("int16")
    return out


def ndrrmf() -> pd.DataFrame:
    """National releases that name one region. Shared releases are only counted, because their amounts are not split."""
    df = pd.read_parquet(CLEAN / "ndrrmf_releases.parquet")
    df = df[df.hazard.isin(["typhoon", "typhoon_and_other"])]
    single = df[df.region_scope == "single"]
    only, mixed = single[single.hazard == "typhoon"], single[single.hazard == "typhoon_and_other"]
    shared = df[df.region_scope == "multiple"].regions_named_psgc.str.split(";").explode()
    out = dim_region()[["region_psgc"]].set_index("region_psgc")
    out["n_ndrrmf_typhoon_single_region"] = only.groupby("region_psgc").size()
    out["ndrrmf_typhoon_single_region_php"] = only.groupby("region_psgc").total_php.sum()
    out["ndrrmf_typhoon_and_other_single_region_php"] = mixed.groupby("region_psgc").total_php.sum()
    out["n_ndrrmf_typhoon_shared_releases"] = shared.value_counts()
    out = out.fillna(0)
    counts = [c for c in out if c.startswith("n_")]
    out[counts] = out[counts].astype("int16")
    return out.reset_index()


def main() -> None:
    dim = pd.read_parquet(CLEAN / "dim_region.parquet")[["region_psgc", "region_name", "region_short", "land_area_km2"]]
    for part in (poverty(), storms(), hazards(), dromic(), ndrrmf()):
        dim = dim.merge(part, on="region_psgc", how="left", validate="one_to_one")
    write_clean(dim, "region_features.parquet")


if __name__ == "__main__":
    main()
