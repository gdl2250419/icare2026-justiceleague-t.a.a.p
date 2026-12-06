"""Step 3: storm tracks in the Philippine Area of Responsibility and their passage near each region.

Winds here are the storm's intensity at its centre, not the wind felt in a region.
"""
import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from shapely.geometry import Polygon

from etl.config import (
    BUFFER_KM, CRS_GEO, CRS_METRIC, KT_TO_KPH, MAX_INTERP_HOURS, MIN_USA_WIND_COVERAGE, PAR_COORDS,
    RAW, SEASON_MAX, SEASON_MIN, TYPHOON_KT, WIND_1MIN_TO_10MIN,
)
from etl.io_utils import write_clean
from etl.s01_boundaries import REGIONS

CSV = RAW / "ibtracs" / "ibtracs.WP.list.v04r01.csv"
COLUMNS = ["SID", "SEASON", "NAME", "ISO_TIME", "NATURE", "LAT", "LON", "TRACK_TYPE",
           "USA_WIND", "WMO_WIND", "WMO_PRES", "DIST2LAND", "LANDFALL"]
PAR = Polygon(PAR_COORDS)


def clean_positive(s: pd.Series) -> pd.Series:
    """Blanks, -9999 and non-positive values become null."""
    v = pd.to_numeric(s.astype(str).str.strip(), errors="coerce")
    return v.where(v > 0)


def load_fixes() -> pd.DataFrame:
    # Row 2 of the file holds units, not data
    df = pd.read_csv(CSV, usecols=COLUMNS, skiprows=[1], dtype=str, keep_default_na=False)
    df.columns = df.columns.str.lower()
    df["season"] = df.season.astype(int)
    df = df[df.season.between(SEASON_MIN, SEASON_MAX)].copy()
    track = df.track_type.str.strip().str.lower()
    print(f"  track types: {track.value_counts().to_dict()}")
    df = df[~track.str.contains("spur")].copy()
    df["iso_time"] = pd.to_datetime(df.iso_time)
    for c in ["lat", "lon", "dist2land", "landfall"]:
        df[c] = pd.to_numeric(df[c].str.strip(), errors="coerce")
    for c in ["usa_wind", "wmo_wind", "wmo_pres"]:
        df[c] = clean_positive(df[c])
    return df.sort_values(["sid", "iso_time"]).reset_index(drop=True)


def add_wind(df: pd.DataFrame) -> pd.DataFrame:
    """One agency (USA_WIND, 1-minute) converted to 10-minute; short gaps filled within a storm."""
    filled = df.usa_wind.copy()
    for _, g in df.groupby("sid", sort=False):
        known = g.usa_wind.notna().to_numpy()
        if known.all() or known.sum() < 2:
            continue
        t = g.iso_time.to_numpy().astype("datetime64[s]").astype("int64") / 3600
        tk = t[known]
        pos = np.searchsorted(tk, t)
        inside = (pos > 0) & (pos < len(tk)) & ~known
        gap = np.full(len(t), np.inf)
        gap[inside] = tk[pos[inside]] - tk[pos[inside] - 1]
        ok = gap <= MAX_INTERP_HOURS
        filled.loc[g.index[ok]] = np.interp(t[ok], tk, g.usa_wind.to_numpy()[known])
    df["wind_interpolated"] = df.usa_wind.isna() & filled.notna()
    df["wind_10min_kt"] = filled * WIND_1MIN_TO_10MIN
    df["wind_10min_kph"] = df.wind_10min_kt * KT_TO_KPH
    return df


def check_wind_coverage(df: pd.DataFrame) -> None:
    in_par = shapely.covers(PAR, shapely.points(df.lon, df.lat))
    synoptic = (df.iso_time.dt.hour % 6 == 0) & (df.iso_time.dt.minute == 0)
    pts = df[in_par & synoptic]
    usa, wmo = pts.usa_wind.notna().mean(), pts.wmo_wind.notna().mean()
    lost = int((pts.usa_wind.isna() & (pts.wmo_wind >= TYPHOON_KT)).sum())
    print(f"  6-hourly PAR points {len(pts)}: USA_WIND {usa:.1%}, WMO_WIND {wmo:.1%}, typhoon-strength gaps {lost}")
    if usa < MIN_USA_WIND_COVERAGE or lost:
        raise SystemExit("USA_WIND gaps exceed the limits in config.py. Review before switching wind source.")


def build_segments(df: pd.DataFrame) -> gpd.GeoDataFrame:
    nxt = df.groupby("sid")[["lat", "lon", "wind_10min_kt", "wind_interpolated"]].shift(-1)
    seg = df[nxt.lat.notna()].copy()
    nxt = nxt.loc[seg.index]
    # A segment takes the stronger of its two ends
    use_end = nxt.wind_10min_kt.fillna(-1) > seg.wind_10min_kt.fillna(-1)
    for c in ["wind_10min_kt", "wind_interpolated"]:
        seg[c] = seg[c].where(~use_end, nxt[c])
    seg["wind_interpolated"] = seg.wind_interpolated.astype(bool)
    seg["wind_10min_kph"] = seg.wind_10min_kt * KT_TO_KPH
    ends = np.stack([seg[["lon", "lat"]].to_numpy(), nxt[["lon", "lat"]].to_numpy(dtype=float)], axis=1)
    seg = gpd.GeoDataFrame(seg, geometry=shapely.linestrings(ends), crs=CRS_GEO)
    return seg[seg.intersects(PAR)].reset_index(drop=True)


def storm_region(seg: gpd.GeoDataFrame, regions: gpd.GeoDataFrame) -> pd.DataFrame:
    m = seg.to_crs(CRS_METRIC)
    frames = []
    for code, geom in zip(regions.region_psgc, regions.geometry):
        simple = geom.simplify(100)  # 100 m is negligible against a 100 km buffer
        shapely.prepare(simple)
        near = m[m.intersects(shapely.box(*simple.buffer(BUFFER_KM * 1000 * 1.01).bounds))]
        dist = near.distance(simple) / 1000
        near = near.assign(dist_km=dist)[dist <= BUFFER_KM]
        g = near.sort_values("wind_10min_kt", ascending=False, na_position="last").groupby("sid")
        out = g.agg(name=("name", "first"), season=("season", "first"), min_dist_km=("dist_km", "min"),
                    max_center_wind_10min_kt=("wind_10min_kt", "max"),
                    wind_interpolated=("wind_interpolated", "first"),
                    first_time=("iso_time", "min")).reset_index()
        out["crossed"] = out.min_dist_km == 0
        out.insert(0, "region_psgc", code)
        frames.append(out)
    return pd.concat(frames, ignore_index=True)


def main() -> None:
    df = load_fixes()
    check_wind_coverage(df)
    seg = build_segments(add_wind(df))
    print(f"  {seg.sid.nunique()} storms, {len(seg)} segments in PAR")
    keep = ["sid", "season", "name", "iso_time", "nature", "track_type", "usa_wind", "wmo_wind", "wmo_pres",
            "dist2land", "landfall", "wind_10min_kt", "wind_10min_kph", "wind_interpolated", "geometry"]
    write_clean(seg[keep], "storm_tracks_par.geoparquet")
    write_clean(storm_region(seg, gpd.read_parquet(REGIONS)), "storm_region_event.parquet")


if __name__ == "__main__":
    main()
