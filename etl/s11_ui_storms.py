"""Step 11: ready-to-draw storm data for the simulation, so the app never opens IBTrACS.

data/ui/storms_index.json   one entry per storm, for lists, search and filters
data/ui/storms/<sid>.json   one storm: positions, strength and wind-field outlines, in time order
data/ui/regions.geojson     region outlines for the map

The index and the region file are small enough to load at start. Load a storm file only when it is picked.
"""
import json
import shutil

import geopandas as gpd
import numpy as np
import pandas as pd

from etl.config import CLEAN, DATA, KT_TO_KPH, PAR_COORDS, REFERENCE, SEASON_MAX, SEASON_MIN
from etl.s03_ibtracs import CSV, add_wind, clean_positive

OUT = DATA / "ui"
BOX = (105, 150, 0, 35)  # lon and lat limits: the approach to the Philippines and the exit
NM_TO_KM = 1.852
EARTH_KM = 6371.0
QUADS = ["ne", "se", "sw", "nw"]
MIN_JTWC_SHARE = 0.8     # share of fixes of 34 kt or more that need a JTWC radius
# PAGASA scale since March 2022, 10-minute wind in km/h
CATEGORIES = [(185, "STY", "Super Typhoon"), (118, "TY", "Typhoon"), (89, "STS", "Severe Tropical Storm"),
              (62, "TS", "Tropical Storm"), (0, "TD", "Tropical Depression")]
# JMA direction of the longer radius, in degrees from north. 9 means a symmetric circle
JMA_DIR = {1: 45, 2: 90, 3: 135, 4: 180, 5: 225, 6: 270, 7: 315, 8: 0}


def category(kph: float) -> str | None:
    # Rounded first, because the scale is defined in whole km/h
    return None if pd.isna(kph) else next(code for low, code, _ in CATEGORIES if round(kph) >= low)


def load() -> pd.DataFrame:
    radii = [f"USA_R{k}_{q.upper()}" for k in (34, 50, 64) for q in QUADS]
    jma = [f"TOKYO_R{k}_{p}" for k in (30, 50) for p in ("DIR", "LONG", "SHORT")]
    cols = ["SID", "SEASON", "NAME", "ISO_TIME", "LAT", "LON", "TRACK_TYPE", "USA_WIND", "WMO_PRES", "USA_PRES", "STORM_SPEED",
            "STORM_DIR", *radii, *jma]
    df = pd.read_csv(CSV, usecols=cols, skiprows=[1], dtype=str, keep_default_na=False)
    df.columns = df.columns.str.lower()
    df["season"] = df.season.astype(int)
    df = df[df.season.between(SEASON_MIN, SEASON_MAX) & ~df.track_type.str.lower().str.contains("spur")].copy()
    df["iso_time"] = pd.to_datetime(df.iso_time)
    for c in ["lat", "lon", "storm_speed", "storm_dir", *(r.lower() for r in radii), *(c.lower() for c in jma)]:
        v = pd.to_numeric(df[c].str.strip(), errors="coerce")
        df[c] = v if c in ("lat", "lon") else v.where(v >= 0)
    for c in ["usa_wind", "wmo_pres", "usa_pres"]:
        df[c] = clean_positive(df[c])
    df = add_wind(df.sort_values(["sid", "iso_time"]).reset_index(drop=True))
    x0, x1, y0, y1 = BOX
    return df[df.lon.between(x0, x1) & df.lat.between(y0, y1)]


def destination(lon: float, lat: float, bearing: np.ndarray, km: np.ndarray) -> list[list[float]]:
    """Points at the given bearings (degrees) and distances from a centre, on a sphere."""
    p, b, d = np.radians(lat), np.radians(bearing), np.asarray(km) / EARTH_KM
    lat2 = np.arcsin(np.sin(p) * np.cos(d) + np.cos(p) * np.sin(d) * np.cos(b))
    lon2 = np.radians(lon) + np.arctan2(np.sin(b) * np.sin(d) * np.cos(p), np.cos(d) - np.sin(p) * np.sin(lat2))
    return [[round(float(x), 3), round(float(y), 3)] for x, y in zip(np.degrees(lon2), np.degrees(lat2))]


def quadrant_ring(lon: float, lat: float, km: list[float]) -> list | None:
    """Outline of a JTWC wind field: one radius for each quadrant (NE, SE, SW, NW)."""
    if not any(km):
        return None
    bearing = np.concatenate([np.arange(0, 91, 15) + 90 * i for i in range(4)])
    ring = destination(lon, lat, bearing, np.repeat(km, 7))
    return [*ring, ring[0]]


def circle_ring(lon: float, lat: float, direction: float, long_km: float, short_km: float) -> list | None:
    """Outline of a JMA wind field: a circle shifted towards the side with the longer radius."""
    if pd.isna(long_km) or long_km == 0:
        return None
    short_km = long_km if pd.isna(short_km) or short_km == 0 else short_km
    if direction in JMA_DIR:
        lon, lat = destination(lon, lat, np.array([JMA_DIR[direction]]), np.array([(long_km - short_km) / 2]))[0]
    return destination(lon, lat, np.arange(0, 361, 15), np.full(25, (long_km + short_km) / 2))


def wind_fields(g: pd.DataFrame) -> tuple[str | None, dict[str, list], list]:
    """One agency per storm, so the size does not jump between definitions."""
    quads = {k: g[[f"usa_r{k}_{q}" for q in QUADS]] for k in (34, 50, 64)}
    strong = g.usa_wind >= 34
    jtwc = quads[34].notna().any(axis=1)[strong].mean() if strong.any() else 0
    if jtwc >= MIN_JTWC_SHARE:
        km = {k: (q.fillna(0) * NM_TO_KM).to_numpy() for k, q in quads.items()}
        rings = {name: [quadrant_ring(x, y, list(r)) for x, y, r in zip(g.lon, g.lat, km[k])]
                 for k, name in ((34, "outer"), (50, "kt50"), (64, "kt64"))}
        return "JTWC", rings, [round(float(r.max())) or None for r in km[34]]
    if g.tokyo_r30_long.gt(0).any():
        rings = {name: [circle_ring(x, y, d, a * NM_TO_KM, b * NM_TO_KM) for x, y, d, a, b in
                        zip(g.lon, g.lat, g[f"tokyo_r{k}_dir"], g[f"tokyo_r{k}_long"], g[f"tokyo_r{k}_short"])]
                 for k, name in ((30, "outer"), (50, "kt50"))}
        rings["kt64"] = [None] * len(g)
        return "JMA", rings, [None if pd.isna(a) or a == 0 else round(a * NM_TO_KM) for a in g.tokyo_r30_long]
    return None, {k: [None] * len(g) for k in ("outer", "kt50", "kt64")}, [None] * len(g)


def column(s: pd.Series, digits: int = 0) -> list:
    return [None if pd.isna(v) else round(float(v), digits) if digits else int(round(float(v))) for v in s]


def dump(path, obj) -> int:
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    return path.stat().st_size


def main() -> None:
    df = load()
    in_par = set(gpd.read_parquet(CLEAN / "storm_tracks_par.geoparquet", columns=["sid", "geometry"]).sid)
    df = df[df.sid.isin(in_par)]
    near = pd.read_parquet(CLEAN / "storm_region_event.parquet").sort_values(["sid", "first_time", "region_psgc"])
    near_by_storm = dict(tuple(near.groupby("sid")))
    names = pd.read_csv(REFERENCE / "storm_local_names.csv", dtype=str)
    known = df[["sid", "name", "season"]].drop_duplicates()
    sid_of = dict(zip(zip(known.name, known.season.astype(str)), known.sid))
    unmatched = [k for k in zip(names.international_name, names.season) if k not in sid_of]
    if unmatched:
        raise ValueError(f"storm_local_names.csv has storms that are not in IBTrACS: {unmatched}")
    local = {sid_of[k]: n for k, n in zip(zip(names.international_name, names.season), names.local_name)}

    shutil.rmtree(OUT / "storms", ignore_errors=True)
    (OUT / "storms").mkdir(parents=True)
    index, total = [], 0
    for sid, g in df.groupby("sid", sort=True):
        if len(g) < 2:
            continue
        source, rings, radius = wind_fields(g)
        cat = [category(k) for k in g.wind_10min_kph]
        n = near_by_storm.get(sid, near.iloc[:0])
        regions = [{"region_psgc": r.region_psgc, "min_distance_km": int(round(r.min_dist_km)), "crossed": bool(r.crossed),
                    "max_center_wind_kph": None if pd.isna(r.max_center_wind_10min_kt) else int(round(r.max_center_wind_10min_kt * KT_TO_KPH)),
                    "first_within_100km": r.first_time.strftime("%Y-%m-%dT%H:%MZ")} for r in n.itertuples()]
        peak = g.wind_10min_kph.max()
        top_radius = max((r for r in radius if r), default=None)
        name = None if g.name.iloc[0] in ("NOT_NAMED", "UNNAMED", "") else g.name.iloc[0].title()
        head = {"sid": sid, "name": name, "local_name": local.get(sid), "season": int(g.season.iloc[0]),
                "start": g.iso_time.min().strftime("%Y-%m-%dT%H:%MZ"), "end": g.iso_time.max().strftime("%Y-%m-%dT%H:%MZ"),
                "peak_wind_kph": None if pd.isna(peak) else int(round(peak)), "peak_category": category(peak),
                "size_source": source, "max_outer_radius_km": top_radius}
        index.append({**head, "n_points": len(g), "n_regions_within_100km": len(regions),
                      "crossed_regions": [r["region_psgc"] for r in regions if r["crossed"]]})
        total += dump(OUT / "storms" / f"{sid}.json", {
            **head, "outer_threshold_kt": {"JTWC": 34, "JMA": 30}.get(source),
            "bbox": [float(g.lon.min()), float(g.lat.min()), float(g.lon.max()), float(g.lat.max())],
            "time": [t.strftime("%Y-%m-%dT%H:%MZ") for t in g.iso_time],
            "hours": column((g.iso_time - g.iso_time.min()).dt.total_seconds() / 3600, 2),
            "lon": column(g.lon, 2), "lat": column(g.lat, 2), "wind_kph": column(g.wind_10min_kph), "category": cat,
            "pressure_hpa": column(g.wmo_pres.fillna(g.usa_pres)), "speed_kph": column(g.storm_speed * KT_TO_KPH),
            "heading_deg": column(g.storm_dir), "outer_radius_km": radius, "rings": rings, "regions": regions})
    size = dump(OUT / "storms_index.json", {
        "schema_version": "1.0.0", "seasons": [SEASON_MIN, SEASON_MAX], "source": "NOAA IBTrACS v04r01",
        "par_outline": [list(p) for p in [*PAR_COORDS, PAR_COORDS[0]]],
        "categories": [{"code": c, "name": n, "min_wind_kph": low} for low, c, n in reversed(CATEGORIES)], "storms": index})

    geo = gpd.read_parquet(CLEAN / "geo_region.geoparquet")
    (OUT / "regions.geojson").unlink(missing_ok=True)
    geo.to_file(OUT / "regions.geojson", driver="GeoJSON", COORDINATE_PRECISION=4, engine="pyogrio")
    s = pd.DataFrame(index)
    print(f"  {len(s)} storms, {total / 1e6:.1f} MB in storm files, index {size / 1e3:.0f} KB, "
          f"regions {(OUT / 'regions.geojson').stat().st_size / 1e6:.1f} MB")
    print(f"  size source: {s.size_source.value_counts(dropna=False).to_dict()}, peak category: {s.peak_category.value_counts(dropna=False).to_dict()}")


if __name__ == "__main__":
    main()
