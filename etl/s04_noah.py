"""Step 4: land area in each UP NOAH hazard class, per province, then per region.

Each province is rasterised on a 30 m grid in EPSG:32651. Where hazard polygons overlap the highest
class wins, and only cells on that province's own land are counted.

    python -m etl.s04_noah                  # both layers, resumes from data/interim/noah
    python -m etl.s04_noah surge4
"""
import sys
import zipfile
from concurrent.futures import ProcessPoolExecutor, as_completed

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
from rasterio import features
from rasterio.transform import from_origin

from etl.config import CRS_METRIC, HAZARD_CLASSES, INTERIM, NOAH_CELL_M, NOAH_LAYERS, REFERENCE
from etl.io_utils import write_clean
from etl.regions import UnknownRegion, normalise, province_pcode, province_regions
from etl.s01_boundaries import PROVINCES

OUT = INTERIM / "noah"
COVERAGE = REFERENCE / "noah_coverage.csv"

# Files whose area is split across several units in the boundary layer
MULTI_UNIT = {
    "METROPOLITANMANILA": ["PH13039", "PH13074", "PH13075", "PH13076"],
    "METROMANILA": ["PH13039", "PH13074", "PH13075", "PH13076"],
    "NCR": ["PH13039", "PH13074", "PH13075", "PH13076"],
    "MAGUINDANAO": ["PH19087", "PH19088"],
    "COTABATO": ["PH12047", "PH19099"],      # includes the BARMM Special Geographic Area
    "NORTHCOTABATO": ["PH12047", "PH19099"],
    "BASILAN": ["PH19007", "PH09097"],       # includes Isabela City
    "COMPOSTELLAVALLEY": ["PH11082"],        # spelling used by the source
}
# The source holds two Misamis Oriental flood files: this one is from 2021, "Misamis Oriental" is an October 2024 revision
SUPERSEDED = {("flood100", "MisamisOriental")}
# No coastline, so no storm surge file is expected
LANDLOCKED = {
    "PH02050", "PH02057", "PH03049", "PH03069", "PH04034", "PH04058", "PH10013", "PH14001", "PH14011",
    "PH14027", "PH14032", "PH14044", "PH14081", "PH16003", "PH19099",
}


def units_for_file(stem: str) -> list[str]:
    key = normalise(stem).replace(" ", "")
    if key in MULTI_UNIT:
        return MULTI_UNIT[key]
    aliases = pd.read_csv(REFERENCE / "province_aliases.csv", dtype=str).alias
    match = {normalise(a).replace(" ", ""): a for a in aliases}.get(key)
    if match is None:
        raise UnknownRegion(f"UP NOAH file {stem!r} matches no province")
    return [province_pcode(match)]


def read_hazard(path, field: str) -> gpd.GeoDataFrame | None:
    with zipfile.ZipFile(path) as z:
        shps = [n for n in z.namelist() if n.lower().endswith(".shp")]
    if not shps:
        return None
    parts = [pyogrio.read_dataframe(f"/vsizip/{path.as_posix()}/{s}", columns=[field]) for s in shps]
    gdf = pd.concat([p.to_crs(CRS_METRIC) for p in parts], ignore_index=True)
    gdf["cls"] = pd.to_numeric(gdf[field], errors="coerce").round()
    odd = set(gdf.cls.dropna().unique()) - set(HAZARD_CLASSES)
    if odd:
        print(f"  {path.stem}: ignoring hazard codes {odd}", flush=True)
    return gdf[gdf.cls.isin(list(HAZARD_CLASSES)) & gdf.geometry.notna()].sort_values("cls")


def process_file(layer: str, stem: str, cell: int = NOAH_CELL_M) -> pd.DataFrame:
    cfg = NOAH_LAYERS[layer]
    codes = units_for_file(stem)
    hazard = read_hazard(cfg["local"] / f"{stem}.zip", cfg["field"])
    if hazard is None:
        return pd.DataFrame({"province_pcode": codes, "status": "missing"})
    prov = gpd.read_parquet(PROVINCES).set_index("province_pcode").loc[codes]
    x0, y0, x1, y1 = prov.total_bounds
    x0, y1 = np.floor(x0 / cell) * cell, np.ceil(y1 / cell) * cell
    shape = (int(np.ceil((y1 - y0) / cell)), int(np.ceil((x1 - x0) / cell)))
    tf = from_origin(x0, y1, cell, cell)
    land = features.rasterize(zip(prov.geometry, range(1, len(prov) + 1)), shape, transform=tf, dtype="uint8")
    # Sorted by class, so later (higher) classes overwrite lower ones
    haz = features.rasterize(zip(hazard.geometry, hazard.cls.astype(int)), shape, transform=tf, dtype="uint8")
    km2 = cell * cell / 1e6
    rows = []
    for i, code in enumerate(codes, 1):
        counts = np.bincount(haz[land == i], minlength=4)
        rows.append({"province_pcode": code, "status": "mapped", "mapped_km2": counts.sum() * km2,
                     **{f"{n}_km2": counts[c] * km2 for c, n in HAZARD_CLASSES.items()}})
    return pd.DataFrame(rows)


def run_layer(layer: str, workers: int = 4) -> None:
    out = OUT / layer
    out.mkdir(parents=True, exist_ok=True)
    files = sorted(NOAH_LAYERS[layer]["local"].glob("*.zip"), key=lambda p: -p.stat().st_size)
    files = [f for f in files if (layer, f.stem) not in SUPERSEDED]
    todo = [f.stem for f in files if not (out / f"{f.stem}.csv").exists()]
    print(f"{layer}: {len(files)} files, {len(todo)} to process", flush=True)
    failed = []
    with ProcessPoolExecutor(workers) as pool:
        jobs = {pool.submit(process_file, layer, s): s for s in todo}
        for n, job in enumerate(as_completed(jobs), 1):
            stem = jobs[job]
            try:
                job.result().to_csv(out / f"{stem}.csv", index=False)
                print(f"  {layer} {n}/{len(todo)} {stem}", flush=True)
            except Exception as e:
                failed.append(stem)
                print(f"  FAILED {layer} {stem}: {type(e).__name__}: {e}", flush=True)
    if failed:
        raise SystemExit(f"{layer}: {len(failed)} files failed: {failed}. Re-run to retry.")


def collect() -> None:
    prov = gpd.read_parquet(PROVINCES).drop(columns="geometry")
    frames = []
    for layer in NOAH_LAYERS:
        res = pd.concat([pd.read_csv(f) for f in sorted((OUT / layer).glob("*.csv"))], ignore_index=True)
        df = prov.merge(res, on="province_pcode", how="left", validate="one_to_one")
        df.insert(0, "hazard", layer)
        df["status"] = df.status.fillna("missing")
        if layer == "surge4":
            inland = df.province_pcode.isin(LANDLOCKED) & (df.status == "missing")
            df.loc[inland, "status"] = "not_applicable"
            df.loc[inland, "mapped_km2"] = df.land_area_km2
            df.loc[inland, ["low_km2", "medium_km2", "high_km2"]] = 0.0
        frames.append(df)
    df = pd.concat(frames, ignore_index=True)
    df[["hazard", "province_pcode", "province_name", "region_psgc", "status"]].to_csv(COVERAGE, index=False)
    assert df.region_psgc.equals(df.province_pcode.map(province_regions()))

    # min_count=1: a region with no mapped province stays null, not zero
    classes = [f"{n}_km2" for n in HAZARD_CLASSES.values()]
    reg = df.groupby(["hazard", "region_psgc"])[["mapped_km2", "land_area_km2", *classes]].sum(min_count=1).reset_index()
    reg["mapped_pct"] = (100 * reg.mapped_km2.fillna(0) / reg.land_area_km2).clip(upper=100)
    long = reg.melt(["hazard", "region_psgc", "mapped_km2", "mapped_pct"], classes, "hazard_class", "area_km2")
    long["hazard_class"] = long.hazard_class.str.removesuffix("_km2")
    long["pct_mapped_land"] = 100 * long.area_km2 / long.mapped_km2
    write_clean(long.sort_values(["hazard", "region_psgc", "hazard_class"]), "hazard_region.parquet")


def main(layers: list[str] | None = None) -> None:
    for layer in layers or NOAH_LAYERS:
        run_layer(layer)
    if all((OUT / layer).exists() for layer in NOAH_LAYERS):
        collect()


if __name__ == "__main__":
    main(sys.argv[1:])
