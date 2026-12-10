/**
 * Custom HYPOTHETICAL storm, built in the browser from points the user plots on the map and a few
 * parameters. The server is a static file server, so this is the one simulated storm made on the
 * client. It follows the same stated rules as risk/simulation.py (smooth track through the points,
 * constant forward speed, ramp to the peak before landfall, Kaplan & DeMaria inland decay,
 * Atkinson & Holliday pressure, wind radii from wind, R-CLIPER rain) and returns the same shape as
 * a backend scenario, so the map and the panel draw it the same way.
 *
 * Past storms: matched with the backend's own similarity rule (risk/simulation.py similarity()), on
 * the historical library it publishes (GET /api/simulation/analogs). Storm impact per region uses
 * the backend's stated rule (see IMPACT). What it does NOT do: score the storm's overall risk (the
 * backend does that for the preconfigured scenarios only) or change anything in the risk model. Each region keeps its backend priority score and class, shown as they are.
 */
import type { RegionsResponse, SimulationAnalogsResponse, SimulationResponse } from '../api/contract.gen';
import type { AnyStorm, RegionView, SimView } from '../api/model';
import { bearing, destination, haversine, rainLevel, rainProfileFromWind, rainRate } from './fields';

export const CUSTOM_ID = 'SIM-CUSTOM';

export interface CustomInput {
  points: [number, number][]; // waypoints (lon, lat), in the order the storm moves
  peakKph: number;            // peak 10-minute-like wind (the backend's scale)
  speedKph: number;           // forward speed
  size: number;               // wind-field size factor (1 = the backend's size rule)
  moisture: number;           // rain factor (1 = R-CLIPER as is)
}

export const CUSTOM_DEFAULT: CustomInput = {
  points: [[131.5, 9.8], [126.2, 10.6], [123.4, 11.2], [120.6, 12.0], [117.5, 13.0]],
  peakKph: 175, speedKph: 18, size: 1, moisture: 1,
};
/** The last custom storm, kept for this browser tab so the action plan can rank regions by it too. */
const KEY = 'taaap.customStorm';
export function loadCustom(): CustomInput | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    return v && Array.isArray(v.points) && v.points.length >= 2 ? { ...CUSTOM_DEFAULT, ...v } : null;
  } catch { return null; }
}
export function saveCustom(input: CustomInput) {
  try { sessionStorage.setItem(KEY, JSON.stringify(input)); } catch { /* storage off: the plan just won't offer it */ }
}
/** Plotted coordinates are kept to 0.01°. */
export const round2 = (v: number) => Math.round(v * 100) / 100;

export const CUSTOM_LIMITS = { peak: [65, 260], speed: [6, 40], points: 8, lon: [112, 140], lat: [3, 23] } as const;

const FINE_H = 0.5, FRAME_H = 3, HORIZON_H = 120, PER = 40, START = 65, GUST = 1.3, BUFFER_KM = 100;
const CONE: [number, number][] = [[0, 30], [24, 90], [48, 160], [72, 240], [96, 320], [120, 400]];
const TIMELINE_H = [0, 6, 12, 24, 48, 72];
const ASYM = [1.15, 1.0, 0.8, 0.95]; // NE, SE, SW, NW (as the backend)

/**
 * Storm impact per region: the backend rule (risk/simulation.py storm_impact, IMPACT_*), repeated here
 * because a custom storm exists only in the browser. tests/test_simulation.py checks these constants
 * match the backend's.
 */
export const IMPACT = { windRange: [62, 280], rainRange: [50, 400], hazard: { wind: 0.6, rain: 0.4 }, power: { hazard: 0.6, people: 0.4 },
  levels: [[50, 'Severe'], [30, 'High'], [15, 'Moderate'], [0, 'Low']] } as const;
type ImpactLevel = (typeof IMPACT.levels)[number][1];
const clamp01 = (v: number, lo: number, hi: number) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
const r1 = (v: number) => Math.round(v * 10) / 10;
export function stormImpact(maxWind: number | null, proximity: number, rainMm: number, b: number | null, c: number | null) {
  const wind = 100 * clamp01(maxWind ?? 0, IMPACT.windRange[0], IMPACT.windRange[1]) * proximity;
  const rain = 100 * clamp01(rainMm, IMPACT.rainRange[0], IMPACT.rainRange[1]);
  const hazard = IMPACT.hazard.wind * wind + IMPACT.hazard.rain * rain;
  const people = (25 * (b ?? 0) + 20 * (c ?? 0)) / 45;
  const score = hazard > 0 && people > 0 ? (hazard / 100) ** IMPACT.power.hazard * (people / 100) ** IMPACT.power.people * 100 : 0;
  const level = IMPACT.levels.find(([lo]) => r1(score) >= lo)![1] as ImpactLevel;
  return { score: r1(score), level, wind: r1(wind), rain: r1(rain), hazard: r1(hazard), people: r1(people), rank: 0 };
}
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

type Cat = 'TD' | 'TS' | 'STS' | 'TY' | 'STY';
const category = (k: number): Cat => { const w = Math.round(k); return w >= 185 ? 'STY' : w >= 118 ? 'TY' : w >= 89 ? 'STS' : w >= 62 ? 'TS' : 'TD'; };
const pressure = (k: number) => Math.round(1010 - (Math.max(k, 0) / 1.852 / 6.7) ** (1 / 0.644));
const radii = (k: number) => [k >= 63 ? 150 + 1.2 * (k - 63) : null, k >= 93 ? 60 + 0.8 * (k - 93) : null, k >= 118 ? 30 + 0.5 * (k - 118) : null];
const interp = (x: number, xs: number[], ys: number[]) => {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  return ys[ys.length - 1];
};
const coneKm = (h: number) => interp(h, CONE.map((c) => c[0]), CONE.map((c) => c[1]));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16) + 'Z';
const r2 = (v: number) => Math.round(v * 100) / 100;

/* ---------------- region outlines, simplified once ---------------- */
interface Ring { xs: Float64Array; ys: Float64Array }
export interface Region { psgc: string; short: string; name: string; rings: Ring[]; box: [number, number, number, number] }
const prepared = new WeakMap<RegionsResponse, Region[]>();
export function regionsOf(geo: RegionsResponse): Region[] {
  let out = prepared.get(geo);
  if (out) return out;
  out = geo.features.map((f) => {
    const g = f.geometry as unknown as { type: string; coordinates: number[][][] | number[][][][] };
    const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as number[][][][];
    const rings: Ring[] = [];
    const box: [number, number, number, number] = [180, 90, -180, -90];
    for (const poly of polys) {
      const xs: number[] = [], ys: number[] = [];
      for (const [x, y] of poly[0]) {
        if (xs.length && Math.abs(x - xs[xs.length - 1]) + Math.abs(y - ys[ys.length - 1]) < 0.015) continue;
        xs.push(x); ys.push(y);
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      }
      if (xs.length >= 3) rings.push({ xs: Float64Array.from(xs), ys: Float64Array.from(ys) });
    }
    const p = f.properties as unknown as { region_psgc: string; region_short: string; region_name: string };
    return { psgc: p.region_psgc, short: p.region_short, name: p.region_name, rings, box };
  });
  prepared.set(geo, out);
  return out;
}

function inside(r: Region, x: number, y: number) {
  if (x < r.box[0] || x > r.box[2] || y < r.box[1] || y > r.box[3]) return false;
  let hit = false;
  for (const { xs, ys } of r.rings) {
    for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
      if ((ys[i] > y) !== (ys[j] > y) && x < ((xs[j] - xs[i]) * (y - ys[i])) / (ys[j] - ys[i]) + xs[i]) hit = !hit;
    }
  }
  return hit;
}

/** Distance (km) from a point to a region: 0 inside; beyond `exactKm` (default ~250 km) only a lower bound (from the bounding box). */
export function distance(r: Region, x: number, y: number, exactKm = 250) {
  const kx = 111.32 * Math.cos((y * Math.PI) / 180), ky = 110.57;
  const bx = Math.max(r.box[0] - x, 0, x - r.box[2]) * kx, by = Math.max(r.box[1] - y, 0, y - r.box[3]) * ky;
  const boxD = Math.hypot(bx, by);
  if (boxD > exactKm) return boxD;
  if (inside(r, x, y)) return 0;
  let best = Infinity;
  for (const { xs, ys } of r.rings) {
    for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
      const ax = (xs[j] - x) * kx, ay = (ys[j] - y) * ky, bxx = (xs[i] - x) * kx, byy = (ys[i] - y) * ky;
      const dx = bxx - ax, dy = byy - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best) best = d;
    }
  }
  return best;
}

function catmullRom(points: [number, number][], per = PER): [number, number][] {
  const p = [points[0], ...points, points[points.length - 1]];
  const out: [number, number][] = [];
  for (let i = 1; i < p.length - 2; i++) {
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p[i - 1][0], p[i][0], p[i + 1][0], p[i + 2][0]), f(p[i - 1][1], p[i][1], p[i + 1][1], p[i + 2][1])]);
    }
  }
  out.push(p[p.length - 2]);
  return out;
}

function quadrantRing(lon: number, lat: number, km: number[]): number[][] {
  const ring: number[][] = [];
  for (let q = 0; q < 4; q++) for (let b = 0; b <= 90; b += 15) ring.push(destination(lon, lat, 90 * q + b, km[q]));
  ring.push(ring[0]);
  return ring.map(([x, y]) => [r2(x), r2(y)]);
}

/**
 * Builds the custom storm. t0Ms: the advisory time (the app's current synoptic hour), which is the
 * storm's first point. Returns null with fewer than two points or a track shorter than one frame.
 */
export function buildCustomStorm(input: CustomInput, geo: RegionsResponse, model: RegionView[], t0Ms: number, library: SimulationAnalogsResponse | null = null): SimView | null {
  if (input.points.length < 2) return null;
  const regions = regionsOf(geo);
  const curve = catmullRom(input.points);
  const s = [0];
  for (let i = 1; i < curve.length; i++) s.push(s[i - 1] + haversine(curve[i - 1][0], curve[i - 1][1], curve[i][0], curve[i][1]));
  const total = s[s.length - 1], kph = input.speedKph;
  // the track runs to the last point (capped at the 5-day horizon), not to the last whole frame
  const end = Math.min(HORIZON_H, total / kph);
  if (end < FRAME_H) return null;
  const xs = s, lons = curve.map((c) => c[0]), lats = curve.map((c) => c[1]);

  const t: number[] = [], lon: number[] = [], lat: number[] = [], land: string[] = [];
  for (let h = 0; h <= end + 1e-9; h += FINE_H) {
    const d = h * kph;
    t.push(h); lon.push(interp(d, xs, lons)); lat.push(interp(d, xs, lats));
    const k = lon.length - 1;
    land.push(regions.find((r) => inside(r, lon[k], lat[k]))?.psgc ?? '');
  }
  const iLand = land.findIndex(Boolean);
  const tLand = iLand >= 0 ? t[iLand] : end * 0.6;
  const tPeak = Math.max(FINE_H, tLand - 6);
  const peak = input.peakKph, start = Math.min(START, peak);

  // wind: rise to the peak over the sea, inland decay, partial recovery back over water
  const wind: number[] = [];
  let w = start, landStart: number | null = null, onLand = 0;
  for (let i = 0; i < t.length; i++) {
    if (i > 0) {
      const dt = t[i] - t[i - 1];
      if (land[i]) {
        if (landStart == null) { landStart = w; onLand = 0; }
        onLand += dt;
        w = 50 + (landStart - 50) * Math.exp(-0.095 * onLand);
      } else {
        landStart = null;
        if (t[i] <= tPeak) w = start + (peak - start) * (1 - (1 - t[i] / tPeak) ** 1.6);
        else if (lon[i] < 117) w = Math.max(45, w - 0.4 * dt);
        else if (t[i] > tLand) w = Math.min(0.8 * peak, w + 0.5 * dt);
        else w = peak;
      }
    }
    wind.push(Math.round(w));
  }

  // regions: distance series, exposure, simulated rain at the region's point nearest the centre
  const byPsgc = new Map(model.map((r) => [r.psgc, r]));
  const profiles = wind.map((x) => rainProfileFromWind(x));
  const rows = regions.map((r) => {
    const d = t.map((_, i) => distance(r, lon[i], lat[i]));
    const within = d.map((x) => x <= BUFFER_KM);
    const first = within.indexOf(true);
    const min = Math.min(...d);
    let rain = 0, rainMax = 0;
    d.forEach((x, i) => { const v = rainRate(profiles[i], x) * input.moisture; rain += v * FINE_H; rainMax = Math.max(rainMax, v); });
    const inCone = d.some((x, i) => x <= coneKm(t[i]));
    const maxWind = first >= 0 ? Math.max(...wind.filter((_, i) => within[i])) : null;
    return { r, d, min, first, inCone, maxWind, rain, rainMax };
  });

  const view = (r: (typeof rows)[number]) => {
    const rv = byPsgc.get(r.r.psgc);
    const f = (id: string) => rv?.factors.find((x) => x.factor_id === id)?.factor_score ?? null;
    const within = r.first >= 0, crossed = within && r.min === 0;
    return {
      region_psgc: r.r.psgc, region_short: r.r.short, region_name: r.r.name, min_distance_km: Math.round(r.min), within_100km: within, crossed,
      in_cone: r.inCone, first_within_100km: within ? iso(t0Ms + t[r.first] * 3.6e6) : null, hours_after_t0: within ? t[r.first] : null,
      max_center_wind_kph: r.maxWind, proximity_weight: crossed ? 1 : within ? Math.round((1 - r.min / BUFFER_KM) * 1000) / 1000 : 0,
      population_exposure: f('B'), socioeconomic_vulnerability: f('C'),
      priority_score: rv?.priority.priority_score ?? null, priority_classification: rv?.priority.priority_classification ?? 'Unclassified',
      exposure_level: crossed ? 'Direct hit' as const : within ? 'Within 100 km' as const : 'In forecast cone' as const,
      rain_total_mm: Math.round(r.rain), rain_max_mm_h: Math.round(r.rainMax * 10) / 10, rain_level: rainLevel(r.rainMax),
      storm_impact: stormImpact(r.maxWind, crossed ? 1 : within ? Math.round((1 - r.min / BUFFER_KM) * 1000) / 1000 : 0, Math.round(r.rain), f('B'), f('C')),
    };
  };
  const exposure = rows.filter((r) => r.first >= 0 || r.inCone).map(view)
    .sort((a, b) => Number(!a.within_100km) - Number(!b.within_100km) || (a.hours_after_t0 ?? 1e9) - (b.hours_after_t0 ?? 1e9) || a.min_distance_km - b.min_distance_km);
  [...exposure].sort((a, b) => b.storm_impact.score - a.storm_impact.score || (a.hours_after_t0 ?? 1e9) - (b.hours_after_t0 ?? 1e9))
    .forEach((r, k) => { r.storm_impact.rank = k + 1; });

  // frames for the map
  // every 3 h, plus the moment the centre passes each plotted point and the end of the track, so the
  // line drawn between frames goes exactly through every point the user placed
  const atPoints = input.points.map((_, k) => s[Math.min(s.length - 1, k * PER)] / kph);
  const fh: number[] = [];
  for (let h = 0; h <= end + 1e-9; h += FRAME_H) fh.push(h);
  for (const h of [...atPoints, end]) {
    if (h > end + 1e-9) continue;
    // a regular frame within 15 min moves onto the point (T0 stays put: it is the first point anyway)
    const k = fh.findIndex((x) => Math.abs(x - h) <= 0.25);
    if (k < 0) fh.push(h); else if (k > 0) fh[k] = h;
  }
  fh.sort((a, b) => a - b);
  const fl = fh.map((h) => interp(h * kph, xs, lons)), fa = fh.map((h) => interp(h * kph, xs, lats));
  const fw = fh.map((h) => Math.round(interp(h, t, wind)));
  const frameAtH = (h: number) => fh.reduce((b, x, k) => (Math.abs(x - h) < Math.abs(fh[b] - h) ? k : b), 0);
  const heading = fl.map((_, k) => Math.round(bearing(fl[Math.max(0, k - 1)], fa[Math.max(0, k - 1)], fl[Math.min(fl.length - 1, k + 1)], fa[Math.min(fl.length - 1, k + 1)])));
  const rings: { outer: (number[][] | null)[]; kt50: (number[][] | null)[]; kt64: (number[][] | null)[] } = { outer: [], kt50: [], kt64: [] };
  const outer: (number | null)[] = [];
  fl.forEach((x, k) => {
    const rr = radii(fw[k]).map((v) => (v == null ? null : v * input.size));
    outer.push(rr[0] == null ? null : Math.round(rr[0] * Math.max(...ASYM)));
    (['outer', 'kt50', 'kt64'] as const).forEach((key, j) => rings[key].push(rr[j] == null ? null : quadrantRing(x, fa[k], ASYM.map((a) => a * rr[j]!))));
  });

  // cone: the track widened on both sides by the lead-time radius, with round ends
  const left: number[][] = [], right: number[][] = [];
  fl.forEach((x, k) => {
    const r = coneKm(fh[k]);
    left.push(destination(x, fa[k], heading[k] - 90, r)); right.push(destination(x, fa[k], heading[k] + 90, r));
  });
  const cap = (k: number, from: number) => Array.from({ length: 7 }, (_, j) => destination(fl[k], fa[k], from + j * 30, coneKm(fh[k])));
  const cone = [...left, ...cap(fl.length - 1, heading[heading.length - 1] - 90), ...right.reverse(), ...cap(0, heading[0] + 90)].map(([x, y]) => [r2(x), r2(y)]);
  cone.push(cone[0]);

  const time = fh.map((h) => iso(t0Ms + h * 3.6e6));
  const fp = fw.map((w) => rainProfileFromWind(w));
  const landfall = iLand >= 0 ? {
    hour: t[iLand], lon: r2(lon[iLand]), lat: r2(lat[iLand]), region_psgc: land[iLand], wind_kph: wind[iLand], category: category(wind[iLand]),
    time: iso(t0Ms + t[iLand] * 3.6e6), region_short: regions.find((r) => r.psgc === land[iLand])?.short ?? land[iLand],
  } : null;
  const at = (h: number) => Math.min(t.length - 1, Math.round(h / FINE_H));
  const phase = (k: number) => {
    if (land[k]) return 'Over land' as const;
    if (landfall && t[k] < landfall.hour) { const c = wind[Math.min(t.length - 1, k + 12)] - wind[k]; return c >= 5 ? 'Intensifying' as const : c <= -5 ? 'Weakening' as const : 'Steady' as const; }
    return landfall ? 'Back over water' as const : 'Steady' as const;
  };
  const timeline = TIMELINE_H.filter((h) => h <= end).map((h) => {
    const k = at(h), r34 = radii(wind[k])[0];
    return {
      hour: h, time: iso(t0Ms + h * 3.6e6), lon: r2(lon[k]), lat: r2(lat[k]), wind_kph: wind[k], gust_kph: Math.round((wind[k] * GUST) / 5) * 5,
      category: category(wind[k]), pressure_hpa: pressure(wind[k]), speed_kph: kph, heading_deg: heading[frameAtH(h)],
      outer_radius_km: r34 == null ? null : Math.round(r34 * input.size * Math.max(...ASYM)), cone_radius_km: Math.round(coneKm(h)),
      rain_peak_mm_h: Math.round(profiles[k][1] * input.moisture * 10) / 10, phase: phase(k),
    };
  });
  const peakWind = Math.max(...wind), nearWind = Math.max(0, ...rows.filter((r) => r.maxWind != null).map((r) => r.maxWind!));
  const landHours = t.filter((_, i) => rows.some((r) => r.d[i] <= BUFFER_KM)).length * FINE_H;
  const reached = rows.filter((r) => r.first >= 0).sort((a, b) => a.first - b.first);

  return {
    schema_version: 'client', simulated: true, data_class: 'simulated', custom: true,
    disclaimer: 'HYPOTHETICAL SIMULATION. This custom storm was plotted in the app. It is not a PAGASA advisory, not a real tropical cyclone and not a warning. Rainfall is simulated, not observed.',
    id: 'custom', storm_id: CUSTOM_ID, name: 'Custom storm', focus: landfall ? `landfall in ${landfall.region_short}` : 'no landfall', issued: iso(t0Ms),
    t0_index: 0, t0_hour: 0, controls: null, risk: null,
    analogs: library ? matchPastStorms(library, { t, lon, lat, wind, rows, kph, nearWind, names: new Map(regions.map((r) => [r.psgc, r.short])), label: 'custom storm' }) : [],
    summary: {
      category: nearWind ? category(nearWind) : null, current_wind_kph: wind[0], current_gust_kph: Math.round((wind[0] * GUST) / 5) * 5,
      current_category: category(wind[0]), current_pressure_hpa: pressure(wind[0]), current_position: [r2(lon[0]), r2(lat[0])],
      peak_wind_kph: peakWind, peak_gust_kph: Math.round((peakWind * GUST) / 5) * 5, peak_category: category(peakWind), forward_speed_kph: kph,
      heading_deg: heading[0], direction: COMPASS[Math.round((heading[0] % 360) / 22.5) % 16], landfall, hours_land_within_100km: landHours,
      peak_rain_mm_h: Math.round(Math.max(...profiles.map((p) => p[1])) * input.moisture * 10) / 10,
    },
    timeline, cone, cone_radii_km: CONE.map(([hour, km]) => ({ hour, km })),
    storm: {
      sid: CUSTOM_ID, name: 'Custom storm', local_name: null, season: new Date(t0Ms).getUTCFullYear(), start: time[0], end: time[time.length - 1],
      peak_wind_kph: Math.max(...fw), peak_category: category(Math.max(...fw)), size_source: 'SIM',
      max_outer_radius_km: Math.max(0, ...outer.filter((x): x is number => x != null)), outer_threshold_kt: 34,
      bbox: [r2(Math.min(...fl)), r2(Math.min(...fa)), r2(Math.max(...fl)), r2(Math.max(...fa))],
      time, hours: fh.map(r2), lon: fl.map(r2), lat: fa.map(r2), wind_kph: fw, category: fw.map(category), pressure_hpa: fw.map(pressure),
      speed_kph: fw.map(() => kph), heading_deg: heading, outer_radius_km: outer, rings,
      regions: reached.map((r) => ({
        region_psgc: r.r.psgc, min_distance_km: Math.round(r.min), crossed: r.min === 0, max_center_wind_kph: r.maxWind, first_within_100km: iso(t0Ms + t[r.first] * 3.6e6),
      })),
    },
    rain: {
      simulated: true, center_mm_h: fp.map((p) => r2(p[0] * input.moisture)), peak_mm_h: fp.map((p) => r2(p[1] * input.moisture)),
      peak_radius_km: fp.map((p) => r2(p[2])), efold_km: fp.map((p) => r2(p[3])),
    },
    regions: exposure.map((r) => ({ ...r })),
  } satisfies SimView;
}

/* ---------------- past storms like this one (risk/simulation.py similarity(), same constants) ---------------- */
type Analog = SimulationResponse['analogs'][number];
type Row = { r: { psgc: string }; d: number[]; first: number };

function meanTrackDistance(ax: number[], ay: number[], bx: number[], by: number[]) {
  if (!ax.length || !bx.length) return Infinity;
  const minA = ax.map(() => Infinity), minB = bx.map(() => Infinity);
  for (let i = 0; i < ax.length; i++) for (let j = 0; j < bx.length; j++) {
    const d = haversine(ax[i], ay[i], bx[j], by[j]);
    if (d < minA[i]) minA[i] = d;
    if (d < minB[j]) minB[j] = d;
  }
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return (mean(minA) + mean(minB)) / 2;
}

function matchPastStorms(lib: SimulationAnalogsResponse, f: { t: number[]; lon: number[]; lat: number[]; wind: number[]; rows: Row[]; kph: number; nearWind: number; names: Map<string, string>; label: string; exclude?: string }): Analog[] {
  const M = lib.method, [x0, x1] = M.comparison_domain.lon, [y0, y1] = M.comparison_domain.lat;
  const { t, lon, lat, wind } = f;
  // the custom track sampled like the library (every track_step_h hours), inside the comparison box
  const step = M.track_step_h, sx: number[] = [], sy: number[] = [];
  t.forEach((h, i) => { if (Math.abs(h % step) < 1e-9 && lon[i] >= x0 && lon[i] <= x1 && lat[i] >= y0 && lat[i] <= y1) { sx.push(lon[i]); sy.push(lat[i]); } });
  // first contact with land (any region within 100 km), the 48 h trend before it and the heading around it
  const iFirst = t.findIndex((_, i) => f.rows.some((r) => r.d[i] <= BUFFER_KM));
  const tFirst = iFirst >= 0 ? t[iFirst] : null;
  const trend = tFirst == null ? null : wind[iFirst] - interp(tFirst - 48, t, wind);
  const lead = t.map((_, i) => i).filter((i) => Math.abs(t[i] % 1) < 1e-9 && (tFirst == null || Math.abs(t[i] - tFirst) <= 24));
  const heading = lead.length >= 2 ? bearing(lon[lead[0]], lat[lead[0]], lon[lead[lead.length - 1]], lat[lead[lead.length - 1]]) : 0;
  const mine = new Set(f.rows.filter((r) => r.first >= 0).map((r) => r.r.psgc));
  const near = f.nearWind || 0;

  const scored = lib.storms.filter((h) => h.sid !== f.exclude).map((h) => {
    const dist = meanTrackDistance(sx, sy, h.lon, h.lat);
    let track = Math.exp(-dist / M.scales.track_km);
    if (h.heading_deg != null) track *= 0.5 + 0.5 * Math.max(0, Math.cos((Math.abs(((heading - h.heading_deg + 540) % 360) - 180) * Math.PI) / 180));
    const theirs = new Set(h.regions), shared = [...mine].filter((x) => theirs.has(x)).sort();
    const union = new Set([...mine, ...theirs]).size;
    const jacc = union ? shared.length / union : 0;
    const path = M.path_parts.track * track + M.path_parts.regions * jacc;
    const speed = h.speed_kph != null ? Math.exp(-Math.abs(f.kph - h.speed_kph) / M.scales.speed_kph) : 0;
    const w = h.near_wind_kph != null ? Math.exp(-Math.abs(near - h.near_wind_kph) / M.scales.wind_kph) : 0;
    const tr = trend != null && h.trend_kph != null ? Math.exp(-Math.abs(trend - h.trend_kph) / M.scales.trend_kph) : 0.5;
    const intensity = 0.7 * w + 0.3 * tr;
    const total = M.similarity_weights.path * path + M.similarity_weights.speed * speed + M.similarity_weights.intensity * intensity;
    const r1 = (v: number) => Math.round(v * 1000) / 10;
    return { h, s: { score: r1(total), path: r1(path), speed: r1(speed), intensity: r1(intensity), track_distance_km: Number.isFinite(dist) ? Math.round(dist) : 9999, shared_regions: shared } };
  }).sort((a, b) => b.s.score - a.s.score).slice(0, M.shown);

  const verb = (v: number) => (v > 10 ? 'strengthened' : v < -10 ? 'weakened' : 'held steady');
  return scored.map(({ h, s }) => {
    const why: string[] = [];
    if (s.shared_regions.length) {
      const n = s.shared_regions.map((c) => f.names.get(c) ?? c);
      why.push(`Came within 100 km of ${n.length} of the same regions (${n.slice(0, 4).join(', ')}${n.length > 4 ? '…' : ''})`);
    }
    why.push(`Tracks ${s.track_distance_km} km apart on average over the Philippines`);
    if (h.speed_kph != null) why.push(`Moved at ${Math.round(h.speed_kph)} km/h (${f.label}: ${Math.round(f.kph)} km/h)`);
    if (h.near_wind_kph != null) why.push(`Centre wind near land ${h.near_wind_kph} km/h (${f.label}: ${near} km/h)`);
    if (h.trend_kph != null && trend != null) why.push(`${verb(h.trend_kph)[0].toUpperCase() + verb(h.trend_kph).slice(1)} in the 48 h before reaching land, as the ${f.label} ${verb(trend)}`);
    return {
      sid: h.sid, name: h.name, local_name: h.local_name, season: h.season, start: h.start,
      peak_wind_kph: h.peak_wind_kph, peak_category: h.peak_category, near_land_wind_kph: h.near_wind_kph,
      forward_speed_kph: h.speed_kph == null ? null : Math.round(h.speed_kph), intensity_change_48h_kph: h.trend_kph == null ? null : Math.round(h.trend_kph),
      regions_within_100km: h.regions, crossed_regions: h.crossed, similarity: s, land_outcome: h.land_outcome,
      used_in_score: true, why_similar: why, impacts: h.impacts,
    };
  });
}

/**
 * Past storms most like any storm the map can play (a replayed past storm included), with the same
 * rule as a custom storm: the track resampled every FINE_H hours, its distance to every region, then
 * matchPastStorms(). The storm itself is left out of the comparison.
 */
export function matchStormHistory(storm: AnyStorm, geo: RegionsResponse, library: SimulationAnalogsResponse): Analog[] {
  const regions = regionsOf(geo);
  const H = storm.hours, h0 = H[0];
  const t: number[] = [], lon: number[] = [], lat: number[] = [], wind: number[] = [];
  const known = H.map((_, k) => k).filter((k) => storm.wind_kph[k] != null);
  for (let h = h0; h <= H[H.length - 1] + 1e-9; h += FINE_H) {
    t.push(h - h0); lon.push(interp(h, H, storm.lon)); lat.push(interp(h, H, storm.lat));
    wind.push(known.length ? Math.round(interp(h, known.map((k) => H[k]), known.map((k) => storm.wind_kph[k]!))) : 0);
  }
  const rows = regions.map((r) => {
    const d = t.map((_, i) => distance(r, lon[i], lat[i]));
    return { r, d, first: d.findIndex((x) => x <= BUFFER_KM) };
  });
  const near = rows.flatMap((r) => r.d.map((x, i) => (x <= BUFFER_KM ? wind[i] : 0)));
  const [x0, x1] = library.method.comparison_domain.lon, [y0, y1] = library.method.comparison_domain.lat;
  const sp = storm.speed_kph.filter((v, k): v is number => v != null && storm.lon[k] >= x0 && storm.lon[k] <= x1 && storm.lat[k] >= y0 && storm.lat[k] <= y1).sort((a, b) => a - b);
  const kph = sp.length ? sp[Math.floor(sp.length / 2)] : 20;
  return matchPastStorms(library, {
    t, lon, lat, wind, rows, kph, nearWind: Math.max(0, ...near), names: new Map(regions.map((r) => [r.psgc, r.short])),
    label: 'replayed storm', exclude: storm.sid,
  });
}

/**
 * Turns a course drawn freehand into plotted points: samples outside the allowed area are dropped,
 * then the line is simplified (Ramer–Douglas–Peucker, with the tolerance raised until it fits) to at
 * most CUSTOM_LIMITS.points points that keep its turns. Distances are in degrees, with longitude
 * scaled by cos(latitude) so a degree east counts as much as a degree north.
 */
export function simplifyCourse(path: [number, number][], max: number = CUSTOM_LIMITS.points): [number, number][] {
  const [x0, x1] = CUSTOM_LIMITS.lon, [y0, y1] = CUSTOM_LIMITS.lat;
  const pts = path.filter(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
  if (pts.length < 2) return pts.map(([x, y]) => [round2(x), round2(y)]);
  const k = Math.cos((pts.reduce((a, p) => a + p[1], 0) / pts.length) * Math.PI / 180);
  const off = (p: [number, number], a: [number, number], b: [number, number]) => {
    const ax = a[0] * k, ay = a[1], bx = b[0] * k - ax, by = b[1] - ay, px = p[0] * k - ax, py = p[1] - ay;
    const l2 = bx * bx + by * by;
    const u = l2 ? Math.max(0, Math.min(1, (px * bx + py * by) / l2)) : 0;
    return Math.hypot(px - u * bx, py - u * by);
  };
  const rdp = (eps: number) => {
    const keep = new Set([0, pts.length - 1]);
    const go = (i: number, j: number) => {
      let far = -1, d = eps;
      for (let m = i + 1; m < j; m++) { const e = off(pts[m], pts[i], pts[j]); if (e > d) { d = e; far = m; } }
      if (far >= 0) { keep.add(far); go(i, far); go(far, j); }
    };
    go(0, pts.length - 1);
    return [...keep].sort((a, b) => a - b).map((i) => pts[i]);
  };
  let eps = 0.15, out = rdp(eps);
  while (out.length > max) { eps *= 1.4; out = rdp(eps); }
  return out.map(([x, y]) => [round2(x), round2(y)]);
}
