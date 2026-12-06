"""Derive the raw indicator table (18 regions) from data/clean. No scoring."""
import geopandas as gpd
import pandas as pd
import shapely

from etl.config import CLEAN, CRS_METRIC, DATA, REFERENCE, TYPHOON_KT
from etl.regions import UnknownRegion, dim_region, province_pcode, province_regions, to_psgc_region
from etl.s08_redcross510 import MIN_REGION_COVERAGE

YEARS = (2006, 2025)
N_YEARS = YEARS[1] - YEARS[0] + 1
# HUC rows that PSA prints separately although no province row includes them
EXTRA_PLACES = {"Cotabato City", "Maguindanao del Norte", "Maguindanao del Sur"}
# Printed at province level but already inside a province row
INSIDE_PROVINCE = {"City of Lapu-Lapu (Opon)", "City of General Santos (Dadiangas)"}


def families_by_region() -> pd.Series:
    """Total families 2023, implied by PSA's number and share of poor families."""
    p = pd.read_parquet(CLEAN / "poverty_region_year.parquet").query("year == 2023").set_index("region_psgc")
    return (1e5 * p.poor_fam_k / p.fam_pov_pct).rename("families_2023")


def families_by_province() -> pd.Series:
    """Families per province, scaled so that provinces add up to their region."""
    root = DATA / "PSA" / "Poverty"
    key = ["region", "geo_name", "geo_level", "fiscal_year"]
    inc = pd.read_parquet(root / "Poverty_Thresholds_Incidence/subnational_poverty_incidence_2018_2023.parquet")[[*key, "fam_pov_pct"]]
    mag = pd.read_parquet(root / "Poverty_Magnitudes/subnational_poverty_magnitudes_2018_2023.parquet")[[*key, "poor_fam_k"]]
    df = inc.merge(mag, on=key).query("fiscal_year == 2023")
    df = df[(df.geo_level.isin(["Province", "NCR District"]) & ~df.geo_name.str.contains("w/o")
             & ~df.geo_name.isin(INSIDE_PROVINCE) & (df.geo_name != "Maguindanao")) | df.geo_name.isin(EXTRA_PLACES)]
    df = df.assign(families=1e5 * df.poor_fam_k / df.fam_pov_pct, pcode=df.geo_name.map(province_pcode))
    fam = df.groupby("pcode").families.sum()
    region = fam.index.map(province_regions())
    return fam * region.map(families_by_region()) / fam.groupby(region).transform("sum")


def years_exposed(radius_km: float) -> pd.Series:
    """Per province: typhoon passes per year, counted by the share of land within radius_km of the centre."""
    prov = gpd.read_parquet(CLEAN / "geo_province.geoparquet").to_crs(CRS_METRIC).set_index("province_pcode")
    land = prov.geometry.make_valid()
    t = gpd.read_parquet(CLEAN / "storm_tracks_par.geoparquet")
    t = t[t.season.between(*YEARS) & (t.wind_10min_kt >= TYPHOON_KT)].to_crs(CRS_METRIC)
    passes = pd.Series(0.0, index=prov.index)
    for _, g in t.groupby("sid"):  # one storm counts once, however many track points it has
        zone = shapely.union_all(g.geometry.values).buffer(radius_km * 1000)
        hit = land.intersects(zone)
        passes[hit] += land[hit].intersection(zone).area / land[hit].area
    return passes / N_YEARS


def exposed_families(radius_km: float) -> pd.Series:
    fam = families_by_province()
    x = fam * years_exposed(radius_km).reindex(fam.index)
    if x.isna().any():
        raise UnknownRegion(f"No boundary for {list(x[x.isna()].index)}")
    return x.groupby(x.index.map(province_regions())).sum()


def usable_510_regions() -> list[str]:
    m = pd.read_parquet(CLEAN / "redcross510_municipality.parquet")
    p = pd.read_parquet(CLEAN / "poverty_region_year.parquet").query("year == 2018").set_index("region_psgc")
    cover = m.groupby("region_psgc").housing_units.sum() / (1e5 * p.poor_fam_k / p.fam_pov_pct)
    return list(cover[cover >= MIN_REGION_COVERAGE].index)


def storm_rainfall(top: int, column: str = "rain_max_24h_mm") -> pd.Series:
    """Mean of each municipality's wettest storms, averaged over the region's housing units."""
    m = pd.read_parquet(CLEAN / "redcross510_municipality.parquet").dropna(subset="housing_units").set_index("mun_code")
    e = pd.read_parquet(CLEAN / "redcross510_storm_municipality.parquet")
    wet = e.sort_values(column, ascending=False).groupby("mun_code").head(top).groupby("mun_code")[column].mean()
    wet = wet.reindex(m.index)
    return (wet * m.housing_units).groupby(m.region_psgc).sum() / m.housing_units.groupby(m.region_psgc).sum()


def weak_housing(column: str = "weak_housing_pct") -> pd.Series:
    m = pd.read_parquet(CLEAN / "redcross510_municipality.parquet").dropna(subset="housing_units")
    return (m[column] * m.housing_units).groupby(m.region_psgc).sum() / m.groupby("region_psgc").housing_units.sum()


def houses_destroyed() -> pd.DataFrame:
    """510 storms to 2020, then DROMIC terminal reports from 2021, so no storm is counted twice."""
    m = pd.read_parquet(CLEAN / "redcross510_municipality.parquet")[["mun_code", "housing_units"]]
    e = pd.read_parquet(CLEAN / "redcross510_storm_municipality.parquet").merge(m, on="mun_code")
    if e.year.max() > 2020:
        raise ValueError("510 storms overlap the DROMIC period")
    old = (e.houses_destroyed_pct * e.housing_units / 100).groupby(e.region_psgc).sum(min_count=1)
    d = pd.read_parquet(CLEAN / "dromic_region_event.parquet").query("event_year >= 2021")
    out = pd.DataFrame({"destroyed_2006_2020_510": old, "housing_units": e.drop_duplicates("mun_code").groupby("region_psgc").housing_units.sum()})
    # DROMIC reports are national and list every affected region, so an unlisted region had no recorded damage
    out["destroyed_2021_2024_dromic"] = d.groupby("region_psgc").houses_total_damaged.sum().astype(float)
    out["destroyed_2021_2024_dromic"] = out.destroyed_2021_2024_dromic.fillna(0)
    out["rate_per_1000"] = 1000 * (out.destroyed_2006_2020_510 + out.destroyed_2021_2024_dromic) / out.housing_units
    return out


def landlocked() -> set[str]:
    """Regions where every province is recorded as having no coast in the surge coverage file."""
    c = pd.read_csv(REFERENCE / "noah_coverage.csv", dtype=str).query("hazard == 'surge4'")
    inland = c.groupby("region_psgc").status.agg(lambda s: (s == "not_applicable").all())
    return set(inland[inland].index)


def surge_share() -> pd.Series:
    h = pd.read_parquet(CLEAN / "hazard_region.parquet").query("hazard == 'surge4' and hazard_class in ['medium', 'high']")
    return h.groupby("region_psgc").pct_mapped_land.sum()


def storm_counts() -> pd.DataFrame:
    s = pd.read_parquet(CLEAN / "storm_region_event.parquet")
    s = s[s.season.between(*YEARS)]
    if s.duplicated(["region_psgc", "sid"]).any():
        raise ValueError("A storm appears twice in one region")
    g = s.groupby("region_psgc")
    return pd.DataFrame({"storms": g.sid.nunique(), "max_wind": g.max_center_wind_10min_kt.max(), "crossings": g.crossed.sum(),
                         "typhoons": s[s.max_center_wind_10min_kt >= TYPHOON_KT].groupby("region_psgc").sid.nunique()})


def population_poverty() -> pd.Series:
    df = pd.read_parquet(DATA / "PSA/Poverty/Poverty_Thresholds_Incidence/subnational_poverty_incidence_2018_2023.parquet")
    df = df.query("geo_level == 'Region' and fiscal_year == 2023")
    return pd.Series(df.pop_pov_pct.astype(float).values, index=df.region.map(to_psgc_region))


def derive(cfg: dict) -> tuple[pd.DataFrame, pd.DataFrame, dict[str, pd.Series], pd.DataFrame]:
    """Return raw values, applicability, alternative definitions for sensitivity, and supporting figures."""
    regions = dim_region().region_psgc
    ok510 = usable_510_regions()
    s, dmg = storm_counts(), houses_destroyed()
    k = cfg["rain_storms_averaged"]
    poverty = pd.read_parquet(CLEAN / "poverty_region_year.parquet").query("year == 2023").set_index("region_psgc")
    raw = pd.DataFrame({
        "A1": s.storms, "A2": s.max_wind, "A3": storm_rainfall(k).reindex(ok510), "A4": surge_share(),
        "B1": exposed_families(cfg["exposure_radius_km"]), "C1": poverty.fam_pov_pct,
        "C2": weak_housing().reindex(ok510), "D1": dmg.rate_per_1000.reindex(ok510),
    }).reindex(regions).astype(float)
    raw.index.name = "region_psgc"
    raw["A1"] = raw.A1.fillna(0)  # the track file covers the whole country, so no row means no storm
    applicable = pd.DataFrame(True, index=raw.index, columns=raw.columns)
    applicable.loc[sorted(landlocked()), "A4"] = False
    raw = raw.where(applicable)
    alternatives = {
        "A1: only storms that crossed the region": ("A1", s.crossings),
        "A1: only typhoon-strength storms": ("A1", s.typhoons.reindex(regions).fillna(0)),
        "A3: single wettest storm": ("A3", storm_rainfall(1).reindex(ok510)),
        "A3: total storm rainfall": ("A3", storm_rainfall(k, "rain_total_mm").reindex(ok510)),
        "B1: within 100 km": ("B1", exposed_families(100)),
        "B1: share of families instead of number": ("B1", raw.B1 / families_by_region()),
        "C1: population instead of family poverty": ("C1", population_poverty()),
        "C2: both roof and wall weak": ("C2", weak_housing("weak_roof_and_wall_pct").reindex(ok510)),
        "D1: number instead of rate": ("D1", (dmg.destroyed_2006_2020_510 + dmg.destroyed_2021_2024_dromic).reindex(ok510)),
    }
    alternatives = {n: (i, v.reindex(regions).astype(float)) for n, (i, v) in alternatives.items()}
    support = raw[[]].join(s).join(families_by_region()).join(dmg)
    return raw, applicable, alternatives, support.reset_index()
