"""Hypothetical upcoming storms: fictional forecasts scored against the historical storms.

    python -m risk.simulation        # after etl.run_all (storm files) and risk.run (factor scores)

THIS IS A SIMULATION. Typhoon Amihan (SIM-AMIHAN) and Typhoon Bagwis (SIM-BAGWIS) do not exist. No
PAGASA or JTWC forecast is read here: the app has no live feed. The step shows what the app would do
with one: a forecast track, cone, intensity, wind field and rainfall, the regions in reach with their
backend priority class, the most similar past storms, and a 0-100 risk score built from those past
storms and from the backend's own region factors. (Amihan is also the Filipino name of the northeast
monsoon; here it is only the name of a made-up storm.)

Written files (served read-only by api/server.py), apart from the historical storm files:

    data/ui/simulation/index.json        the two storms, the scenario controls and one line per scenario
    data/ui/simulation/<scenario>.json   one scenario: track, cone, timeline, rainfall, regions, analogs, risk
    data/ui/simulation/analogs.json      the past storms compared (HISTORICAL observations), so the app can match a custom storm

Each storm has its own fixed track and intensity history (Amihan intensifies rapidly just before it
reaches Eastern Visayas and Bicol; Bagwis peaks a day out and weakens slightly before Northern and
Central Luzon). A scenario is one storm at one forward speed (slow/moderate/fast) and one peak
intensity (STS/TY/STY): all 18 are written, so the score changes in the app when the user changes
either, and the server stays a file server.

Method (every weight is in WEIGHTS / SIMILARITY / RAIN below and is written into each file):

1. Forecast. A smooth track through the storm's waypoints, moving at a constant forward speed. The
   advisory time T0 is 800 km before landfall, so slower storms reach land later. Wind follows the
   storm's intensity history over the sea, decays over land (Kaplan & DeMaria 1995 inland decay) and
   drifts down over the South China Sea. Pressure from wind (Atkinson & Holliday 1977), wind radii
   from wind speed. Cone radius grows with lead time like typical 5-day track errors.
2. Rainfall (SIMULATED, not observed: the storm data has no rainfall). R-CLIPER rain-rate profile
   (Tuleya et al. 2007) from the storm's wind: rate rises to a peak near the centre and falls off
   exponentially outwards. Region totals integrate that rate at the region's point nearest the centre.
   Levels: light < 2.5, moderate 2.5-7.5, heavy 7.5-15 (PAGASA's yellow band), extreme >= 15 mm/h
   (PAGASA's orange and red bands).
3. Similarity with each past storm that came within 100 km of a region (0-100):
   path 50% (mean distance between the tracks over the Philippines, heading, regions in common),
   forward speed 20%, intensity 30% (wind near land, and its change over the 48 h before).
4. Risk score (0-100) = weighted sum of five parts, each 0-100:
   forecast wind near land, what the most similar past storms did over land, the backend's population
   exposure (factor B) and socioeconomic vulnerability (factor C) of the regions in reach, how many
   regions are in reach, and how long land is within 100 km of the centre (set by forward speed).
   The backend's priority scores and classes are shown next to each region as they are; nothing here
   changes or recomputes them.
"""
from __future__ import annotations

import json
import math
import shutil
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

from etl.config import BUFFER_KM, CLEAN, CRS_GEO, CRS_METRIC, DATA, PAR_COORDS
from etl.s11_ui_storms import category, dump, quadrant_ring

ROOT = Path(__file__).resolve().parents[1]
UI = DATA / "ui"
OUT = UI / "simulation"
EARTH_KM = 6371.0
SCHEMA_VERSION = "2.0.0"

ISSUED = "2026-12-10T00:00Z"  # nominal advisory time; the app shows times relative to T0 (and places T0 at the current synoptic hour)
DISCLAIMER = ("HYPOTHETICAL SIMULATION. {name} is a fictional storm made up to demonstrate the app. "
              "It is not a PAGASA advisory, not a real tropical cyclone and not a warning. "
              "The app has no live PAGASA or JTWC feed. Rainfall is simulated, not observed.")

# The two storms: waypoints (lon, lat), east to west (landfall is found from the region outlines),
# and an intensity history over the sea:
#   peak_before_h  hours before landfall when the peak is reached
#   ramp           shape of the rise to the peak (higher = later, faster intensification)
#   at_landfall    fraction of the peak left at landfall (after the peak, wind eases linearly to it)
STORMS = {
    "amihan": {
        "id": "SIM-AMIHAN", "name": "Amihan", "focus": "Eastern Visayas and Bicol",
        "description": "Rapid intensification over the Philippine Sea; landfall in Northern Samar, then across Sorsogon, "
                       "Masbate and Burias towards Mindoro",
        "waypoints": [(147, 9.6), (139, 10.9), (130.5, 11.9), (125.6, 12.35), (124.0, 12.75), (122.4, 13.2), (120.6, 13.6),
                      (117, 14.4), (109, 15.8)],
        "intensity": {"peak_before_h": 6, "ramp": 2.6, "at_landfall": 1.0},
        "default": {"speed": "moderate", "intensity": "sty"},
    },
    "bagwis": {
        "id": "SIM-BAGWIS", "name": "Bagwis", "focus": "Northern and Central Luzon",
        "description": "Peaks a day before landfall, then weakens slightly; landfall on the Isabela-Aurora coast, "
                       "crosses the Cordillera and exits over La Union-Pangasinan",
        "waypoints": [(147, 13.2), (139, 14.5), (131, 15.6), (122.3, 16.45), (121.0, 16.55), (119.8, 16.8), (117, 17.6),
                      (112, 19.0), (108, 20.2)],
        "intensity": {"peak_before_h": 30, "ramp": 1.4, "at_landfall": 0.85},
        "default": {"speed": "moderate", "intensity": "ty"},
    },
}
SPEEDS = {"slow": {"label": "Slow", "kph": 12, "description": "12 km/h: long exposure to wind and rain"},
          "moderate": {"label": "Moderate", "kph": 20, "description": "20 km/h: typical for the Philippine Sea"},
          "fast": {"label": "Fast", "kph": 30, "description": "30 km/h: short exposure"}}
# Winds use the backend's convention (JTWC 1-minute wind × 0.93, km/h), so they compare directly with the past storms.
INTENSITIES = {"sts": {"label": "Severe Tropical Storm", "short": "STS", "peak_kph": 110},
               "ty": {"label": "Typhoon", "short": "TY", "peak_kph": 165},
               "sty": {"label": "Super Typhoon", "short": "STY", "peak_kph": 235}}

T0_KM_BEFORE_LANDFALL = 800
HOURS_BEFORE_T0 = 24       # simulated positions before the advisory
HORIZON_H = 120            # 5-day forecast, like PAGASA's track forecast
FRAME_H = 3                # frames in the storm file (the map glides between them)
FINE_H = 0.25              # step for distances to regions
START_WIND = 65            # km/h at T0 - 24 h
GUST_FACTOR = 1.3          # gust ≈ 1.3 × 10-minute mean wind over open terrain
# track-forecast cone radius (km) by lead time (h)
CONE = [(0, 30), (24, 90), (48, 160), (72, 240), (96, 320), (120, 400)]
TIMELINE_H = [0, 6, 12, 24, 48, 72]

# Simulated rainfall: R-CLIPER (Tuleya, DeMaria & Kuligowski 2007), azimuthal-mean rain rate in in/day
# from the max wind in kt (U = 1 + (Vmax - 35) / 33):
#   T0 = a1 + b1 U (rate at the centre), Tm = a2 + b2 U (peak rate), rm = a3 + b3 U (km), re = a4 + b4 U (km)
#   R(r) = T0 + (Tm - T0) r / rm  for r < rm;  Tm exp(-(r - rm) / re)  beyond
RAIN = {"a1": -1.10, "b1": 3.96, "a2": -1.60, "b2": 4.80, "a3": 64.5, "b3": -13.0, "a4": 150.0, "b4": -16.0}
IN_DAY_TO_MM_H = 25.4 / 24
RAIN_LEVELS = [(15.0, "extreme", "Extreme"), (7.5, "heavy", "Heavy"), (2.5, "moderate", "Moderate"), (0.1, "light", "Light")]

# Similarity with a past storm (weights sum to 1)
SIMILARITY = {"path": 0.5, "speed": 0.2, "intensity": 0.3}
PATH_PARTS = {"track": 0.6, "regions": 0.4}
TRACK_SCALE_KM = 200       # mean track distance at which the track similarity falls to 1/e
SPEED_SCALE_KPH = 10
WIND_SCALE_KPH = 40
TREND_SCALE_KPH = 40
DOMAIN = (114, 132, 4, 22)  # lon/lat box where tracks are compared: the Philippines and its approaches
N_ANALOGS = 8               # shown in the app
N_SCORE_ANALOGS = 10        # used in the score
LIBRARY_STEP_H = 3          # analogs.json: track sampled every 3 h (the app matches custom storms on the same samples)

# Risk score parts (points, sum 100)
WEIGHTS = {"intensity": 30, "analogs": 25, "exposure": 25, "reach": 10, "duration": 10}
WIND_RANGE = (62, 280)      # km/h: tropical-storm force → 0, near the strongest landfalls on record (Haiyan 2013: 293) → 100
REACH_FULL = 6              # proximity-weighted regions in reach for 100
DURATION_FULL_H = 36        # hours with land within 100 km for 100
LEVELS = [(75, "Very high"), (50, "High"), (25, "Moderate"), (0, "Low")]

# Storm impact per region (which regions does THIS storm hurt most?). INFORM-style: a weighted
# geometric mean of the storm's hazard at the region and the people at risk there, so a region ranks
# high only if the storm hits it hard AND many vulnerable people live there.
#   wind  = centre wind while within 100 km, 62 -> 0 and 280 km/h -> 100, times the proximity weight
#           (1 for a direct hit, falling to 0 at 100 km)
#   rain  = simulated storm-total rain at the region's nearest point, 50 -> 0 and 400 mm -> 100
#   hazard = 60% wind + 40% rain
#   people at risk = population exposure (factor B, 25 pts) and socioeconomic vulnerability (factor C, 20 pts)
#   impact = hazard^0.6 x people^0.4 (0-100)
# The same rule runs in the browser for a custom storm (frontend/src/sim/customStorm.ts).
IMPACT_RAIN_MM = (50, 400)
IMPACT_HAZARD = {"wind": 0.6, "rain": 0.4}
IMPACT_POWER = {"hazard": 0.6, "people": 0.4}
IMPACT_LEVELS = [(50, "Severe"), (30, "High"), (15, "Moderate"), (0, "Low")]


# ---------------------------------------------------------------- geometry
def haversine(lon1, lat1, lon2, lat2):
    p1, p2 = np.radians(lat1), np.radians(lat2)
    h = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(np.subtract(lon2, lon1)) / 2) ** 2
    return 2 * EARTH_KM * np.arcsin(np.sqrt(np.clip(h, 0, 1)))


def bearing(lon1, lat1, lon2, lat2):
    p1, p2, dl = np.radians(lat1), np.radians(lat2), np.radians(np.subtract(lon2, lon1))
    return (np.degrees(np.arctan2(np.sin(dl) * np.cos(p2), np.cos(p1) * np.sin(p2) - np.sin(p1) * np.cos(p2) * np.cos(dl))) + 360) % 360


def circle(lon, lat, km, n=36):
    p, d = math.radians(lat), km / EARTH_KM
    b = np.radians(np.linspace(0, 360, n, endpoint=False))
    lat2 = np.arcsin(np.sin(p) * np.cos(d) + np.cos(p) * np.sin(d) * np.cos(b))
    lon2 = math.radians(lon) + np.arctan2(np.sin(b) * np.sin(d) * np.cos(p), np.cos(d) - np.sin(p) * np.sin(lat2))
    return shapely.Polygon(np.column_stack([np.degrees(lon2), np.degrees(lat2)]))


def catmull_rom(points: list[tuple[float, float]], per_segment: int = 60) -> np.ndarray:
    """Smooth curve through the waypoints (centripetal-free uniform Catmull-Rom), as (lon, lat) rows."""
    p = np.array([points[0], *points, points[-1]], dtype=float)
    out = []
    for i in range(1, len(p) - 2):
        t = np.linspace(0, 1, per_segment, endpoint=False)[:, None]
        p0, p1, p2, p3 = p[i - 1], p[i], p[i + 1], p[i + 2]
        out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t ** 2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    out.append(p[-2][None, :])
    return np.vstack(out)


def scale(v, lo, hi):
    return float(np.clip((v - lo) / (hi - lo), 0, 1)) if v is not None and not pd.isna(v) else 0.0


def pressure_from_wind(kph: float) -> int:
    """Atkinson & Holliday (1977) wind-pressure relation, 10-minute wind."""
    kt = max(kph, 0) / 1.852
    return int(round(1010 - (kt / 6.7) ** (1 / 0.644)))


def radii(kph: float) -> tuple[float | None, float | None, float | None]:
    """Wind radii (km) of 34, 50 and 64 kt from the wind speed: a simple, stated size model."""
    r34 = 150 + 1.2 * (kph - 63) if kph >= 63 else None
    r50 = 60 + 0.8 * (kph - 93) if kph >= 93 else None
    r64 = 30 + 0.5 * (kph - 118) if kph >= 118 else None
    return r34, r50, r64


def rain_profile(kph: float) -> tuple[float, float, float, float]:
    """R-CLIPER rain-rate profile for a wind (backend km/h): centre and peak rate (mm/h), radius of the peak and e-folding distance (km)."""
    kt = max(kph, 0) / 0.93 / 1.852  # back to the 1-minute wind R-CLIPER is fitted on
    u = 1 + (kt - 35) / 33
    t0 = max(0.0, RAIN["a1"] + RAIN["b1"] * u) * IN_DAY_TO_MM_H
    tm = max(0.0, RAIN["a2"] + RAIN["b2"] * u) * IN_DAY_TO_MM_H
    rm = max(10.0, RAIN["a3"] + RAIN["b3"] * u)
    re = max(60.0, RAIN["a4"] + RAIN["b4"] * u)
    return t0, tm, rm, re


def rain_rate(kph: float, r_km):
    t0, tm, rm, re = rain_profile(kph)
    r = np.asarray(r_km, float)
    return np.where(r < rm, t0 + (tm - t0) * r / rm, tm * np.exp(-(r - rm) / re))


def rain_level(mm_h: float) -> str | None:
    return next((lid for lo, lid, _ in RAIN_LEVELS if mm_h >= lo), None)


# ---------------------------------------------------------------- inputs
def load_regions() -> tuple[gpd.GeoDataFrame, shapely.Geometry, shapely.Geometry]:
    geo = gpd.read_parquet(CLEAN / "geo_region.geoparquet").sort_values("region_psgc").reset_index(drop=True)
    metric = geo.to_crs(CRS_METRIC)
    metric["geometry"] = metric.geometry.simplify(200)
    land_geo = shapely.unary_union(geo.geometry.simplify(0.005).values)
    shapely.prepare(land_geo)
    return metric, land_geo, shapely.unary_union(metric.geometry.values)


def load_factors() -> dict[str, dict]:
    cfg = json.loads((ROOT / "risk" / "config.json").read_text(encoding="utf-8"))
    folder = ROOT / "outputs" / "typhoon_risk" / f"v{cfg['model_version']}"
    pri = {r["region_psgc"]: r for r in json.loads((folder / "regional_priority.json").read_text(encoding="utf-8"))["data"]}
    out = {k: {"region_short": v["region_short"], "region_name": v["region_name"], "priority_score": v["priority_score"],
               "priority_classification": v["priority_classification"]} for k, v in pri.items()}
    for f in json.loads((folder / "factor_results.json").read_text(encoding="utf-8"))["data"]:
        out[f["region_psgc"]][f"factor_{f['factor_id']}"] = f["factor_score"]
    return out


def load_impacts() -> dict[str, dict]:
    """Recorded impacts per storm id, where the backend has them (DROMIC 2020+, Red Cross 510 municipal data)."""
    out: dict[str, dict] = {}
    d = pd.read_parquet(CLEAN / "dromic_region_event.parquet")
    d = d.assign(sid=d.sids.str.split(";")).explode("sid")
    for sid, g in d.groupby("sid"):
        out.setdefault(sid, {})["dromic"] = {
            "report_id": g.report_id.iloc[0], "regions": int(g.region_psgc.nunique()),
            "affected_persons": int(g.affected_persons.sum()), "displaced_persons": int(g.displaced_persons_cum.sum()),
            "houses_totally_damaged": int(g.houses_total_damaged.sum()), "houses_partially_damaged": int(g.houses_partial_damaged.sum())}
    r = pd.read_parquet(CLEAN / "redcross510_storm_municipality.parquet")
    for sid, g in r.groupby("sid"):
        rep = g[g.damage_status == "reported"]
        out.setdefault(sid, {})["redcross510"] = {
            "municipalities": int(len(g)),
            "max_rain_total_mm": None if g.rain_total_mm.isna().all() else round(float(g.rain_total_mm.max())),
            "max_wind_ms": None if g.wind_max_ms.isna().all() else round(float(g.wind_max_ms.max()), 1),
            "municipalities_with_reported_damage": int(len(rep)),
            "mean_houses_destroyed_pct": None if rep.houses_destroyed_pct.isna().all() else round(float(rep.houses_destroyed_pct.mean()), 1)}
    return out


def load_history() -> list[dict]:
    """Features of every past storm that came within 100 km of a region, from the backend's storm files."""
    index = json.loads((UI / "storms_index.json").read_text(encoding="utf-8"))
    x0, x1, y0, y1 = DOMAIN
    out = []
    for s in index["storms"]:
        if not s["n_regions_within_100km"]:
            continue
        f = json.loads((UI / "storms" / f"{s['sid']}.json").read_text(encoding="utf-8"))
        h, lon, lat = np.array(f["hours"], float), np.array(f["lon"], float), np.array(f["lat"], float)
        wind = np.array([np.nan if w is None else w for w in f["wind_kph"]], float)
        speed = np.array([np.nan if v is None else v for v in f["speed_kph"]], float)
        inside = (lon >= x0) & (lon <= x1) & (lat >= y0) & (lat <= y1)
        if inside.sum() < 2:
            continue
        # hourly positions inside the domain, for track distances
        hh = np.arange(h[0], h[-1] + 1e-9, 1.0)
        hl, ha = np.interp(hh, h, lon), np.interp(hh, h, lat)
        keep = (hl >= x0) & (hl <= x1) & (ha >= y0) & (ha <= y1)
        regions = f["regions"]
        near_wind = max((r["max_center_wind_kph"] for r in regions if r["max_center_wind_kph"] is not None), default=None)
        # closest approach to land: the frame nearest the first 100 km contact
        first = min(pd.Timestamp(r["first_within_100km"]) for r in regions)
        t_first = (first - pd.Timestamp(f["time"][0])).total_seconds() / 3600
        w_first = np.interp(t_first, h[~np.isnan(wind)], wind[~np.isnan(wind)]) if (~np.isnan(wind)).sum() >= 2 else np.nan
        w_before = np.interp(t_first - 48, h[~np.isnan(wind)], wind[~np.isnan(wind)]) if (~np.isnan(wind)).sum() >= 2 else np.nan
        sp = speed[inside & ~np.isnan(speed)]
        lead = (np.abs(hh - t_first) <= 24) & keep
        head = float(bearing(hl[lead][0], ha[lead][0], hl[lead][-1], ha[lead][-1])) if lead.sum() >= 2 else None
        out.append({
            "sid": s["sid"], "name": s["name"], "local_name": s["local_name"], "season": s["season"], "start": s["start"],
            "peak_wind_kph": s["peak_wind_kph"], "peak_category": s["peak_category"],
            "lon": hl[keep], "lat": ha[keep], "heading": head,
            "speed": float(np.median(sp)) if len(sp) else None,
            "near_wind": near_wind, "trend": None if np.isnan(w_first) or np.isnan(w_before) else float(w_first - w_before),
            "regions": {r["region_psgc"]: r for r in regions},
            "crossed": [r["region_psgc"] for r in regions if r["crossed"]],
        })
    return out


# ---------------------------------------------------------------- forecast
def forecast(storm_key: str, speed_id: str, intensity_id: str, land_geo, regions_m, land_m) -> dict:
    kph, peak = SPEEDS[speed_id]["kph"], INTENSITIES[intensity_id]["peak_kph"]
    prof = STORMS[storm_key]["intensity"]
    curve = catmull_rom(STORMS[storm_key]["waypoints"])
    seg = haversine(curve[:-1, 0], curve[:-1, 1], curve[1:, 0], curve[1:, 1])
    s = np.concatenate([[0], np.cumsum(seg)])
    on_land = shapely.contains_xy(land_geo, curve[:, 0], curve[:, 1])
    s_land = float(s[np.argmax(on_land)])
    s0 = s_land - T0_KM_BEFORE_LANDFALL
    t_land = T0_KM_BEFORE_LANDFALL / kph

    t = np.arange(-HOURS_BEFORE_T0, HORIZON_H + 1e-9, FINE_H)
    dist = np.clip(s0 + kph * t, 0, s[-1])
    lon, lat = np.interp(dist, s, curve[:, 0]), np.interp(dist, s, curve[:, 1])
    over = shapely.contains_xy(land_geo, lon, lat)

    # wind: the storm's own rise to its peak over the sea, easing to its landfall level, inland decay,
    # slow decay over the SCS
    wind = np.empty_like(t)
    t_peak = t_land - prof["peak_before_h"]
    w_land = peak * prof["at_landfall"]
    w, land_start_w, hours_on_land = START_WIND, None, 0.0
    for i, ti in enumerate(t):
        if i == 0:
            wind[i] = w
            continue
        dt = ti - t[i - 1]
        if over[i]:
            if land_start_w is None:
                land_start_w, hours_on_land = w, 0.0
            hours_on_land += dt
            bg = 50.0  # Kaplan & DeMaria background wind, km/h
            w = bg + (land_start_w - bg) * math.exp(-0.095 * hours_on_land)
        else:
            if land_start_w is not None:  # back over water: the decay level becomes the new start
                land_start_w = None
            if ti <= t_peak:
                frac = (ti + HOURS_BEFORE_T0) / (t_peak + HOURS_BEFORE_T0)
                # ramp > 2: slow start then rapid intensification; otherwise a steady rise that levels off
                w = START_WIND + (peak - START_WIND) * (frac ** prof["ramp"] if prof["ramp"] > 2 else 1 - (1 - frac) ** 1.6)
            elif lon[i] < 117:  # cooler, sheared South China Sea
                w = max(45.0, w - 0.4 * dt)
            elif ti > t_land:  # over the inland seas between islands: slight recovery
                w = min(0.8 * w_land, w + 0.5 * dt)
            else:  # between the peak and landfall: ease to the landfall level
                w = peak + (w_land - peak) * (ti - t_peak) / max(1e-9, t_land - t_peak)
        wind[i] = w
    wind = np.round(wind)

    # distances to every region along the fine track
    pts = gpd.GeoSeries(gpd.points_from_xy(lon, lat), crs=CRS_GEO).to_crs(CRS_METRIC).values
    regions, near_any = [], np.zeros(len(t), bool)
    fut = t >= 0
    for code, geom in zip(regions_m.region_psgc, regions_m.geometry):
        d = shapely.distance(pts, geom) / 1000
        within = d <= BUFFER_KM
        near_any |= within
        # simulated rain at the region's point nearest the centre, from T0 on
        rate = np.array([float(rain_rate(w, x)) for w, x in zip(wind[fut], d[fut])])
        rain = {"rain_total_mm": int(round(rate.sum() * FINE_H)), "rain_max_mm_h": round(float(rate.max()), 1)}
        rain["rain_level"] = rain_level(rain["rain_max_mm_h"])
        if not within.any():
            regions.append({"region_psgc": code, "min_distance_km": int(round(d.min())), "within_100km": False, **rain})
            continue
        regions.append({"region_psgc": code, "min_distance_km": int(round(d.min())), "within_100km": True,
                        "crossed": bool(d.min() == 0), "first_hour": float(t[np.argmax(within)]),
                        "max_center_wind_kph": int(wind[within].max()), **rain})
    land_hours = float(near_any[t >= 0].sum() * FINE_H)

    # frames for the map, every FRAME_H hours
    fi = np.where(np.isclose(np.mod(t + HOURS_BEFORE_T0, FRAME_H), 0))[0]
    fl, fa, fw = lon[fi], lat[fi], wind[fi]
    fh = t[fi]
    heading = [int(round(bearing(fl[max(0, k - 1)], fa[max(0, k - 1)], fl[min(len(fl) - 1, k + 1)], fa[min(len(fl) - 1, k + 1)])))
               for k in range(len(fl))]
    rings = {"outer": [], "kt50": [], "kt64": []}
    asym = np.array([1.15, 1.0, 0.8, 0.95])  # NE, SE, SW, NW: wider on the right of a westward track
    outer_km = []
    for x, y, wk in zip(fl, fa, fw):
        r = radii(wk)
        outer_km.append(None if r[0] is None else int(round(r[0] * asym.max())))
        for key, rk in zip(("outer", "kt50", "kt64"), r):
            rings[key].append(None if rk is None else quadrant_ring(float(x), float(y), list(rk * asym)))

    # forecast cone: union of growing circles along the forecast part of the track
    lead = fh[fh >= 0]
    cone_r = np.interp(lead, [c[0] for c in CONE], [c[1] for c in CONE])
    cone = shapely.unary_union([circle(float(x), float(y), float(r)) for x, y, r in zip(fl[fh >= 0], fa[fh >= 0], cone_r)])
    cone = cone.simplify(0.02)
    if cone.geom_type == "MultiPolygon":
        cone = max(cone.geoms, key=lambda g: g.area)
    cone_m = gpd.GeoSeries([cone], crs=CRS_GEO).to_crs(CRS_METRIC).iloc[0]
    for r, geom in zip(regions, regions_m.geometry):
        r["in_cone"] = bool(cone_m.intersects(geom))

    i_land = int(np.argmax(over)) if over.any() else None
    landfall = None
    if i_land is not None:
        p_m = gpd.GeoSeries(gpd.points_from_xy([lon[i_land]], [lat[i_land]]), crs=CRS_GEO).to_crs(CRS_METRIC).iloc[0]
        code = regions_m.region_psgc.iloc[int(np.argmin(shapely.distance(p_m, regions_m.geometry.values)))]
        landfall = {"hour": float(t[i_land]), "lon": round(float(lon[i_land]), 2), "lat": round(float(lat[i_land]), 2),
                    "region_psgc": code, "wind_kph": int(wind[i_land]), "category": category(wind[i_land])}

    def phase(k: int) -> str:
        if t[k] < 0:
            return "Simulated past position"
        if over[k]:
            return "Over land"
        if landfall and t[k] < landfall["hour"]:
            change = wind[min(len(t) - 1, k + int(6 / FINE_H))] - wind[k]
            return "Intensifying" if change >= 5 else "Weakening" if change <= -5 else "Steady"
        return "Back over water"

    timeline = []
    for h in TIMELINE_H:
        k = int(np.argmin(np.abs(t - h)))
        if k >= len(t):
            continue
        r34 = radii(wind[k])[0]
        timeline.append({"hour": h, "lon": round(float(lon[k]), 2), "lat": round(float(lat[k]), 2), "wind_kph": int(wind[k]),
                         "gust_kph": int(round(wind[k] * GUST_FACTOR / 5) * 5), "category": category(wind[k]),
                         "pressure_hpa": pressure_from_wind(wind[k]), "speed_kph": kph,
                         "heading_deg": heading[int(np.argmin(np.abs(fh - h)))],
                         "outer_radius_km": None if r34 is None else int(round(r34 * asym.max())),
                         "cone_radius_km": int(np.interp(h, [c[0] for c in CONE], [c[1] for c in CONE])),
                         "rain_peak_mm_h": round(rain_profile(wind[k])[1], 1), "phase": phase(k)})

    # features for the similarity, computed the same way as for the past storms
    x0, x1, y0, y1 = DOMAIN
    hourly = np.isclose(np.mod(t, 1), 0)
    dom = hourly & (lon >= x0) & (lon <= x1) & (lat >= y0) & (lat <= y1)
    i_first = int(np.argmax(near_any)) if near_any.any() else None
    t_first = t[i_first] if i_first is not None else None
    lead_k = hourly & (np.abs(t - t_first) <= 24) if t_first is not None else hourly
    lk = np.where(lead_k)[0]
    feats = {
        "lon": lon[dom], "lat": lat[dom], "speed": float(kph),
        "near_wind": int(max((r["max_center_wind_kph"] for r in regions if r["within_100km"]), default=0)) or None,
        "trend": None if i_first is None else float(wind[i_first] - np.interp(t_first - 48, t, wind)),
        "heading": float(bearing(lon[lk[0]], lat[lk[0]], lon[lk[-1]], lat[lk[-1]])),
        "regions": {r["region_psgc"] for r in regions if r["within_100km"]},
    }
    return {"t": t, "lon": lon, "lat": lat, "wind": wind, "frames": (fh, fl, fa, fw, heading, outer_km, rings),
            "regions": regions, "cone": cone, "landfall": landfall, "timeline": timeline, "land_hours": land_hours,
            "feats": feats, "kph": kph, "t_land": t_land}


# ---------------------------------------------------------------- similarity
def storm_impact(max_wind, proximity, rain_mm, b, c) -> dict:
    """One region's storm impact (see IMPACT_*): the parts and the 0-100 score, rounded as published."""
    wind = 100 * scale(max_wind or 0, *WIND_RANGE) * proximity
    rain = 100 * scale(rain_mm, *IMPACT_RAIN_MM)
    hazard = IMPACT_HAZARD["wind"] * wind + IMPACT_HAZARD["rain"] * rain
    people = (25 * (b or 0) + 20 * (c or 0)) / 45
    score = (hazard / 100) ** IMPACT_POWER["hazard"] * (people / 100) ** IMPACT_POWER["people"] * 100 if hazard > 0 and people > 0 else 0.0
    return {"score": round(score, 1), "level": next(n for lo, n in IMPACT_LEVELS if round(score, 1) >= lo),
            "wind": round(wind, 1), "rain": round(rain, 1), "hazard": round(hazard, 1), "people": round(people, 1)}


def mean_track_distance(ax, ay, bx, by) -> float:
    """Symmetric mean closest distance (km) between two sampled tracks."""
    if len(ax) == 0 or len(bx) == 0:
        return float("inf")
    d = haversine(ax[:, None], ay[:, None], bx[None, :], by[None, :])
    return float((d.min(axis=1).mean() + d.min(axis=0).mean()) / 2)


def similarity(sim: dict, h: dict) -> dict:
    track = math.exp(-mean_track_distance(sim["lon"], sim["lat"], h["lon"], h["lat"]) / TRACK_SCALE_KM)
    if h["heading"] is not None:
        diff = abs((sim["heading"] - h["heading"] + 180) % 360 - 180)
        track *= 0.5 + 0.5 * max(0.0, math.cos(math.radians(diff)))
    a, b = sim["regions"], set(h["regions"])
    jacc = len(a & b) / len(a | b) if a | b else 0.0
    path = PATH_PARTS["track"] * track + PATH_PARTS["regions"] * jacc
    speed = math.exp(-abs(sim["speed"] - h["speed"]) / SPEED_SCALE_KPH) if h["speed"] is not None else 0.0
    wind = math.exp(-abs((sim["near_wind"] or 0) - h["near_wind"]) / WIND_SCALE_KPH) if h["near_wind"] is not None else 0.0
    trend = math.exp(-abs(sim["trend"] - h["trend"]) / TREND_SCALE_KPH) if sim["trend"] is not None and h["trend"] is not None else 0.5
    intensity = 0.7 * wind + 0.3 * trend
    total = SIMILARITY["path"] * path + SIMILARITY["speed"] * speed + SIMILARITY["intensity"] * intensity
    return {"score": round(100 * total, 1), "path": round(100 * path, 1), "speed": round(100 * speed, 1),
            "intensity": round(100 * intensity, 1), "track_distance_km": int(round(mean_track_distance(sim["lon"], sim["lat"], h["lon"], h["lat"]))),
            "shared_regions": sorted(a & b)}


def outcome(h: dict) -> float:
    """What a past storm did over land (0-100): its centre wind within 100 km of a region, and how many regions."""
    return 100 * (0.6 * scale(h["near_wind"], *WIND_RANGE) + 0.4 * min(1.0, len(h["regions"]) / 8))


def reasons(sim: dict, h: dict, s: dict, names: dict) -> list[str]:
    out = []
    if s["shared_regions"]:
        n = [names[c] for c in s["shared_regions"]]
        out.append(f"Came within 100 km of {len(n)} of the same regions ({', '.join(n[:4])}{'…' if len(n) > 4 else ''})")
    out.append(f"Tracks {s['track_distance_km']} km apart on average over the Philippines")
    if h["speed"] is not None:
        out.append(f"Moved at {round(h['speed'])} km/h (simulated: {round(sim['speed'])} km/h)")
    if h["near_wind"] is not None:
        out.append(f"Centre wind near land {h['near_wind']} km/h (simulated: {sim['near_wind']} km/h)")
    if h["trend"] is not None and sim["trend"] is not None:
        verb = lambda v: "strengthened" if v > 10 else "weakened" if v < -10 else "held steady"
        out.append(f"{verb(h['trend']).capitalize()} in the 48 h before reaching land, as the simulated storm {verb(sim['trend'])}")
    return out


# ---------------------------------------------------------------- scenario
def iso(hours: float) -> str:
    return (pd.Timestamp(ISSUED) + pd.Timedelta(hours=float(hours))).strftime("%Y-%m-%dT%H:%MZ")


def scenario(storm_key, speed_id, intensity_id, history, factors, impacts, land_geo, regions_m, land_m) -> dict:
    meta = STORMS[storm_key]
    f = forecast(storm_key, speed_id, intensity_id, land_geo, regions_m, land_m)
    feats = f["feats"]
    names = {k: v["region_short"] for k, v in factors.items()}

    scored = sorted(((similarity(feats, h), h) for h in history), key=lambda x: -x[0]["score"])
    top = scored[:N_SCORE_ANALOGS]
    w = np.array([s["score"] ** 2 for s, _ in top])
    analog_part = float(np.dot(w, [outcome(h) for _, h in top]) / w.sum()) if w.sum() else 0.0

    reach = [r for r in f["regions"] if r["within_100km"]]
    for r in reach:
        r["proximity_weight"] = 1.0 if r["crossed"] else round(1 - r["min_distance_km"] / BUFFER_KM, 3)
    wsum = sum(r["proximity_weight"] for r in reach)
    ev = lambda c: (25 * (factors[c].get("factor_B") or 0) + 20 * (factors[c].get("factor_C") or 0)) / 45
    exposure = sum(r["proximity_weight"] * ev(r["region_psgc"]) for r in reach) / wsum if wsum else 0.0

    parts = {
        "intensity": 100 * scale(feats["near_wind"], *WIND_RANGE),
        "analogs": analog_part,
        "exposure": exposure,
        "reach": 100 * min(1.0, wsum / REACH_FULL),
        "duration": 100 * min(1.0, f["land_hours"] / DURATION_FULL_H),
    }
    score = sum(WEIGHTS[k] * v / 100 for k, v in parts.items())
    level = next(name for lo, name in LEVELS if score >= lo)
    explain = {
        "intensity": f"Forecast centre wind within 100 km of land peaks at {feats['near_wind']} km/h ({category(feats['near_wind'])}); "
                     f"{WIND_RANGE[0]} km/h scores 0, {WIND_RANGE[1]} km/h scores 100.",
        "analogs": f"Similarity-weighted land outcome of the {len(top)} most similar past storms "
                   f"(their centre wind near land and how many regions they reached).",
        "exposure": "Population exposure (factor B, 25 pts) and socioeconomic vulnerability (factor C, 20 pts) from the backend model, "
                    f"averaged over the {len(reach)} regions in reach, weighted by how close the centre passes.",
        "reach": f"{wsum:.1f} proximity-weighted regions within 100 km of the forecast track; {REACH_FULL} or more scores 100.",
        "duration": f"Land within 100 km of the centre for about {round(f['land_hours'])} h at {f['kph']} km/h; "
                    f"{DURATION_FULL_H} h or more scores 100.",
    }
    risk = {"score": round(score, 1), "level": level, "levels": [{"min": lo, "label": n} for lo, n in LEVELS],
            "parts": [{"id": k, "label": {"intensity": "Forecast intensity near land", "analogs": "Similar past storms",
                                           "exposure": "Exposure & vulnerability", "reach": "Regions in reach",
                                           "duration": "Exposure duration"}[k],
                       "weight": WEIGHTS[k], "value": round(v, 1), "points": round(WEIGHTS[k] * v / 100, 1), "explanation": explain[k]}
                      for k, v in parts.items()]}

    analogs = []
    for s, h in scored[:N_ANALOGS]:
        regs = h["regions"]
        analogs.append({
            "sid": h["sid"], "name": h["name"], "local_name": h["local_name"], "season": h["season"], "start": h["start"],
            "peak_wind_kph": h["peak_wind_kph"], "peak_category": h["peak_category"],
            "near_land_wind_kph": h["near_wind"], "forward_speed_kph": None if h["speed"] is None else int(round(h["speed"])),
            "intensity_change_48h_kph": None if h["trend"] is None else int(round(h["trend"])),
            "regions_within_100km": sorted(regs), "crossed_regions": h["crossed"],
            "similarity": s, "land_outcome": round(outcome(h), 1), "used_in_score": any(h is x for _, x in top),
            "why_similar": reasons(feats, h, s, names), "impacts": impacts.get(h["sid"]),
        })

    fh, fl, fa, fw, heading, outer_km, rings = f["frames"]
    t0 = fh[0]
    storm = {
        "sid": meta["id"], "name": meta["name"], "local_name": None, "season": int(ISSUED[:4]),
        "start": iso(fh[0]), "end": iso(fh[-1]), "peak_wind_kph": int(fw.max()), "peak_category": category(fw.max()),
        "size_source": "SIM", "max_outer_radius_km": max(r for r in outer_km if r), "outer_threshold_kt": 34,
        "bbox": [round(float(fl.min()), 2), round(float(fa.min()), 2), round(float(fl.max()), 2), round(float(fa.max()), 2)],
        "time": [iso(h) for h in fh], "hours": [round(float(h - t0), 2) for h in fh],
        "lon": [round(float(x), 2) for x in fl], "lat": [round(float(y), 2) for y in fa],
        "wind_kph": [int(x) for x in fw], "category": [category(x) for x in fw],
        "pressure_hpa": [pressure_from_wind(x) for x in fw], "speed_kph": [f["kph"]] * len(fh), "heading_deg": heading,
        "outer_radius_km": outer_km, "rings": rings,
        "regions": [{"region_psgc": r["region_psgc"], "min_distance_km": r["min_distance_km"], "crossed": r["crossed"],
                     "max_center_wind_kph": r["max_center_wind_kph"], "first_within_100km": iso(r["first_hour"])}
                    for r in sorted(reach, key=lambda r: r["first_hour"])],
    }
    exposure_rows = []
    for r in f["regions"]:
        if not (r["within_100km"] or r["in_cone"]):
            continue
        fac = factors[r["region_psgc"]]
        exposure_rows.append({
            "region_psgc": r["region_psgc"], "region_short": fac["region_short"], "region_name": fac["region_name"],
            "min_distance_km": r["min_distance_km"], "within_100km": r["within_100km"], "crossed": r.get("crossed", False),
            "in_cone": r["in_cone"], "first_within_100km": iso(r["first_hour"]) if r["within_100km"] else None,
            "hours_after_t0": round(r["first_hour"], 1) if r["within_100km"] else None,
            "max_center_wind_kph": r.get("max_center_wind_kph"), "proximity_weight": r.get("proximity_weight", 0.0),
            "population_exposure": fac.get("factor_B"), "socioeconomic_vulnerability": fac.get("factor_C"),
            "priority_score": fac["priority_score"], "priority_classification": fac["priority_classification"],
            "exposure_level": "Direct hit" if r.get("crossed") else "Within 100 km" if r["within_100km"] else "In forecast cone",
            "rain_total_mm": r["rain_total_mm"], "rain_max_mm_h": r["rain_max_mm_h"], "rain_level": r["rain_level"],
            "storm_impact": storm_impact(r.get("max_center_wind_kph"), r.get("proximity_weight", 0.0), r["rain_total_mm"],
                                         fac.get("factor_B"), fac.get("factor_C"))})
    exposure_rows.sort(key=lambda r: (not r["within_100km"], r["hours_after_t0"] if r["hours_after_t0"] is not None else 1e9, r["min_distance_km"]))
    # rank by impact (ties: earlier arrival first)
    for k, r in enumerate(sorted(exposure_rows, key=lambda r: (-r["storm_impact"]["score"], r["hours_after_t0"] if r["hours_after_t0"] is not None else 1e9))):
        r["storm_impact"]["rank"] = k + 1

    lf = f["landfall"]
    prof = [rain_profile(x) for x in fw]
    return {
        "schema_version": SCHEMA_VERSION, "simulated": True, "data_class": "simulated", "disclaimer": DISCLAIMER.format(name=meta["name"]),
        "id": f"{storm_key}-{speed_id}-{intensity_id}", "storm_id": meta["id"], "name": meta["name"], "focus": meta["focus"], "issued": ISSUED,
        "t0_index": int(np.argmin(np.abs(fh))), "t0_hour": round(float(-t0), 2),
        "controls": {"storm": storm_key, "speed": speed_id, "intensity": intensity_id},
        "summary": {
            "category": category(feats["near_wind"]) if feats["near_wind"] else None,
            "current_wind_kph": int(f["wind"][np.argmin(np.abs(f["t"]))]),
            "current_gust_kph": int(round(f["wind"][np.argmin(np.abs(f["t"]))] * GUST_FACTOR / 5) * 5),
            "current_category": category(f["wind"][np.argmin(np.abs(f["t"]))]),
            "current_pressure_hpa": pressure_from_wind(f["wind"][np.argmin(np.abs(f["t"]))]),
            "current_position": [round(float(f["lon"][np.argmin(np.abs(f["t"]))]), 2), round(float(f["lat"][np.argmin(np.abs(f["t"]))]), 2)],
            "peak_wind_kph": int(f["wind"].max()), "peak_gust_kph": int(round(f["wind"].max() * GUST_FACTOR / 5) * 5),
            "peak_category": category(f["wind"].max()),
            "forward_speed_kph": f["kph"], "heading_deg": timeline_heading(f["timeline"]), "direction": compass(timeline_heading(f["timeline"])),
            "landfall": None if lf is None else {**lf, "time": iso(lf["hour"]), "region_short": names[lf["region_psgc"]]},
            "hours_land_within_100km": round(f["land_hours"], 1),
            "peak_rain_mm_h": round(max(x[1] for x in prof), 1),
        },
        "timeline": [{**e, "time": iso(e["hour"])} for e in f["timeline"]],
        "cone": [[round(x, 2), round(y, 2)] for x, y in f["cone"].exterior.coords],
        "cone_radii_km": [{"hour": h, "km": km} for h, km in CONE],
        "storm": storm,
        # simulated rain-rate profile per storm frame (R-CLIPER): the map draws the rain field from it
        "rain": {"simulated": True, "center_mm_h": [round(x[0], 2) for x in prof], "peak_mm_h": [round(x[1], 2) for x in prof],
                 "peak_radius_km": [round(x[2], 1) for x in prof], "efold_km": [round(x[3], 1) for x in prof]},
        "regions": exposure_rows,
        "risk": risk,
        "analogs": analogs,
    }


def timeline_heading(timeline: list[dict]) -> int:
    return timeline[0]["heading_deg"]


def compass(deg: float) -> str:
    names = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
    return names[int((deg % 360) / 22.5 + 0.5) % 16]


def method() -> dict:
    return {
        "similarity_weights": SIMILARITY, "path_parts": PATH_PARTS,
        "scales": {"track_km": TRACK_SCALE_KM, "speed_kph": SPEED_SCALE_KPH, "wind_kph": WIND_SCALE_KPH, "trend_kph": TREND_SCALE_KPH},
        "comparison_domain": {"lon": list(DOMAIN[:2]), "lat": list(DOMAIN[2:])},
        "risk_weights": WEIGHTS, "wind_range_kph": list(WIND_RANGE), "reach_full": REACH_FULL, "duration_full_h": DURATION_FULL_H,
        "rain_model": {"name": "R-CLIPER (Tuleya, DeMaria & Kuligowski 2007)", "coefficients_in_per_day": RAIN},
        "storm_impact": {"wind_range_kph": list(WIND_RANGE), "rain_range_mm": list(IMPACT_RAIN_MM), "hazard_weights": IMPACT_HAZARD,
                         "powers": IMPACT_POWER, "levels": [{"min": lo, "label": n} for lo, n in IMPACT_LEVELS]},
        "analogs_in_score": N_SCORE_ANALOGS, "cone_radii_km": [{"hour": h, "km": km} for h, km in CONE],
        "notes": [
            "Similarity = 50% path (60% mean distance between the tracks over the Philippines, scaled by heading; 40% share of regions within 100 km in common), "
            "20% forward speed, 30% intensity (70% centre wind near land, 30% change in wind over the 48 h before reaching land).",
            "Risk score = sum of five parts: forecast intensity near land (30), similar past storms' land outcome (25), "
            "exposure and vulnerability of the regions in reach (25, backend factors B and C), regions in reach (10), exposure duration (10).",
            "Past storms: NOAA IBTrACS v04r01 tracks via the backend storm files, 1980-2025. Recorded impacts: DSWD DROMIC (2020 onwards) "
            "and Red Cross 510 municipal data, only where the backend has them; they are shown for context and are not part of the score.",
            "Forecast track, intensity, cone and wind radii are generated by simple stated rules, not by a weather model.",
            "Rainfall is SIMULATED from the storm's wind with the R-CLIPER rain-rate profile; it is not an observation or a PAGASA rainfall "
            "forecast. Region totals are at the region's point nearest the centre, from T0 on. Levels: light < 2.5, moderate 2.5-7.5, "
            "heavy 7.5-15 (PAGASA yellow band), extreme 15 mm/h or more (PAGASA orange and red bands).",
            "Storm impact per region = hazard^0.6 x people at risk^0.4. Hazard = 60% wind (centre wind within 100 km, 62-280 km/h, "
            "times the proximity weight) + 40% simulated storm-total rain (50-400 mm). People at risk = factors B (25) and C (20). "
            "Levels: Severe 50+, High 30-50, Moderate 15-30, Low below 15. It ranks regions for this storm only.",
            "Each region keeps its backend priority score and class; the simulation does not change or recompute the risk model.",
        ],
    }


def analog_library(history: list[dict], impacts: dict) -> dict:
    """The past storms the scenarios are compared with, as historical observations, plus the similarity
    constants, so the app can match a storm plotted in the browser with the same rule (similarity())."""
    x0, x1, y0, y1 = DOMAIN
    r = lambda v: None if v is None else round(float(v), 1)
    return {
        "schema_version": SCHEMA_VERSION, "data_class": "historical",
        "description": "Past tropical cyclones that came within 100 km of a Philippine region (backend storm files). Historical "
                       "observations, used only to find storms similar to a hypothetical or custom storm.",
        "method": {"similarity_weights": SIMILARITY, "path_parts": PATH_PARTS,
                   "scales": {"track_km": TRACK_SCALE_KM, "speed_kph": SPEED_SCALE_KPH, "wind_kph": WIND_SCALE_KPH, "trend_kph": TREND_SCALE_KPH},
                   "comparison_domain": {"lon": [x0, x1], "lat": [y0, y1]}, "track_step_h": LIBRARY_STEP_H, "shown": N_ANALOGS},
        "storms": [{
            "sid": h["sid"], "name": h["name"], "local_name": h["local_name"], "season": h["season"], "start": h["start"],
            "peak_wind_kph": h["peak_wind_kph"], "peak_category": h["peak_category"],
            "near_wind_kph": h["near_wind"], "speed_kph": r(h["speed"]), "trend_kph": r(h["trend"]), "heading_deg": r(h["heading"]),
            "regions": sorted(h["regions"]), "crossed": h["crossed"], "land_outcome": round(outcome(h), 1),
            "lon": [round(float(v), 2) for v in h["lon"][::LIBRARY_STEP_H]], "lat": [round(float(v), 2) for v in h["lat"][::LIBRARY_STEP_H]],
            "impacts": impacts.get(h["sid"]),
        } for h in history if len(h["lon"])],
    }


def main() -> None:
    regions_m, land_geo, land_m = load_regions()
    factors = load_factors()
    impacts = load_impacts()
    history = load_history()
    shutil.rmtree(OUT, ignore_errors=True)
    OUT.mkdir(parents=True)
    rows = []
    for k in STORMS:
        for v in SPEEDS:
            for i in INTENSITIES:
                doc = scenario(k, v, i, history, factors, impacts, land_geo, regions_m, land_m)
                dump(OUT / f"{doc['id']}.json", doc)
                lf = doc["summary"]["landfall"]
                rows.append({"id": doc["id"], "storm": k, "speed": v, "intensity": i, "risk_score": doc["risk"]["score"],
                             "risk_level": doc["risk"]["level"], "peak_category": doc["summary"]["peak_category"],
                             "landfall_hour": None if lf is None else lf["hour"],
                             "landfall_region_psgc": None if lf is None else lf["region_psgc"],
                             "peak_rain_mm_h": doc["summary"]["peak_rain_mm_h"],
                             "top_analog_sid": doc["analogs"][0]["sid"] if doc["analogs"] else None})
    dump(OUT / "analogs.json", analog_library(history, impacts))
    dump(OUT / "index.json", {
        "schema_version": SCHEMA_VERSION, "simulated": True, "data_class": "simulated",
        "disclaimer": "HYPOTHETICAL SIMULATION. These storms are fictional and made up to demonstrate the app. They are not PAGASA "
                      "advisories, not real tropical cyclones and not warnings. The app has no live PAGASA or JTWC feed.",
        "issued": ISSUED,
        "storms": [{"key": k, "id": m["id"], "name": m["name"], "designation": f"Typhoon {m['name']} (hypothetical, {m['id']})",
                    "hypothetical": True, "focus": m["focus"], "description": m["description"],
                    "disclaimer": DISCLAIMER.format(name=m["name"]),
                    "default": f"{k}-{m['default']['speed']}-{m['default']['intensity']}"} for k, m in STORMS.items()],
        "controls": {
            "speed": [{"id": k, "label": v["label"], "kph": v["kph"], "description": v["description"]} for k, v in SPEEDS.items()],
            "intensity": [{"id": k, "label": v["label"], "short": v["short"], "peak_kph": v["peak_kph"]} for k, v in INTENSITIES.items()],
        },
        "rain_levels": [{"id": lid, "label": label, "min_mm_h": lo} for lo, lid, label in reversed(RAIN_LEVELS)],
        "timeline_hours": TIMELINE_H,
        "scenarios": rows, "history_storms_compared": len(history), "method": method(),
        "par_outline": [list(p) for p in [*PAR_COORDS, PAR_COORDS[0]]],
    })
    s = pd.DataFrame(rows)
    print(f"  {len(rows)} scenarios from {len(history)} past storms; risk {s.risk_score.min()}–{s.risk_score.max()}")
    print(s[["id", "risk_score", "risk_level", "landfall_hour", "landfall_region_psgc", "peak_rain_mm_h", "top_analog_sid"]].to_string(index=False))


if __name__ == "__main__":
    main()
