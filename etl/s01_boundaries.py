"""Step 1: build the 18-region layer (with NIR) and the province layer used by later steps."""
import geopandas as gpd
import pyogrio

from etl.config import CLEAN, CRS_EQUAL_AREA, CRS_GEO, CRS_METRIC, INTERIM, N_REGIONS, RAW
from etl.io_utils import write_clean
from etl.regions import dim_region, province_regions

GDB = RAW / "boundaries" / "phl_admin_boundaries.gdb.zip"
PROVINCES = INTERIM / "provinces_32651.parquet"
REGIONS = INTERIM / "regions_32651.parquet"
SIMPLIFY_M = 250


def main() -> None:
    prov = pyogrio.read_dataframe(GDB, layer="phl_admin2", columns=["adm2_name", "adm2_pcode"])
    prov = prov.rename(columns={"adm2_name": "province_name", "adm2_pcode": "province_pcode"}).to_crs(CRS_METRIC)
    prov["geometry"] = prov.geometry.make_valid()
    prov["region_psgc"] = prov.province_pcode.map(province_regions())
    if prov.region_psgc.isna().any():
        raise ValueError(f"Provinces without a region: {prov[prov.region_psgc.isna()].province_name.tolist()}")
    prov["land_area_km2"] = prov.area / 1e6
    INTERIM.mkdir(parents=True, exist_ok=True)
    prov.to_parquet(PROVINCES)
    # Tracked copy, so the risk step runs without the raw boundary file
    small = prov.copy()
    small["geometry"] = small.geometry.simplify_coverage(SIMPLIFY_M)
    small = small.to_crs(CRS_GEO)
    small["geometry"] = small.geometry.make_valid()
    write_clean(small, "geo_province.geoparquet")

    reg = prov[["region_psgc", "geometry"]].dissolve("region_psgc").reset_index()
    reg["geometry"] = reg.geometry.make_valid()
    reg["land_area_km2"] = reg.area / 1e6
    reg["land_area_km2_equal_area"] = reg.to_crs(CRS_EQUAL_AREA).area / 1e6
    if len(reg) != N_REGIONS:
        raise ValueError(f"Expected {N_REGIONS} regions, got {len(reg)}")
    reg.to_parquet(REGIONS)

    dim = dim_region().merge(reg.drop(columns="geometry"), on="region_psgc", validate="one_to_one")
    write_clean(dim, "dim_region.parquet")

    # Map copy: simplified together so shared borders stay aligned
    web = dim_region().merge(reg[["region_psgc", "geometry"]], on="region_psgc", validate="one_to_one")
    web = gpd.GeoDataFrame(web, geometry="geometry", crs=CRS_METRIC)
    web["geometry"] = web.geometry.simplify_coverage(SIMPLIFY_M)
    web = web.to_crs(CRS_GEO)
    web["geometry"] = web.geometry.make_valid()
    write_clean(web, "geo_region.geoparquet")


if __name__ == "__main__":
    main()
