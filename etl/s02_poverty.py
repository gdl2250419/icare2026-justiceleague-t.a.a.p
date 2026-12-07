"""Step 2: regional poverty. Incidence among families is the chosen metric."""
import pandas as pd

from etl.config import DATA
from etl.io_utils import write_clean
from etl.regions import to_psgc_region

POVERTY = DATA / "PSA" / "Poverty"
KEYS = ["region", "fiscal_year"]
INCIDENCE = ["fam_pov_pct", "fam_pov_se", "fam_pov_cv_pct", "fam_pov_ci_low", "fam_pov_ci_high"]


def main() -> None:
    inc = pd.read_parquet(POVERTY / "Poverty_Thresholds_Incidence" / "subnational_poverty_incidence_2018_2023.parquet")
    mag = pd.read_parquet(POVERTY / "Poverty_Magnitudes" / "subnational_poverty_magnitudes_2018_2023.parquet")
    inc = inc.loc[inc.geo_level == "Region", KEYS + INCIDENCE]
    mag = mag.loc[mag.geo_level == "Region", KEYS + ["poor_fam_k"]]
    df = inc.merge(mag, on=KEYS, how="outer", validate="one_to_one")
    df.insert(0, "region_psgc", df.region.map(to_psgc_region))
    df = df.drop(columns="region").rename(columns={"fiscal_year": "year"})
    df["year"] = df.year.astype("int16")
    write_clean(df.sort_values(["region_psgc", "year"]), "poverty_region_year.parquet")


if __name__ == "__main__":
    main()
