/**
 * Wind and rain fields around a storm centre, for the map's wind-speed, wind-direction and rainfall
 * layers. These are stated parametric models drawn from the storm file's own values, not observations:
 *
 * - Wind (all storms): modified Rankine vortex. Radius of maximum wind from the max wind and latitude
 *   (Willoughby, Darling & Rahn 2006); the decay exponent is fitted so the wind falls to the backend's
 *   outer-ring threshold (34 kt, or 30 kt for JMA sizes) at the backend's outer_radius_km. Forward
 *   motion adds half the forward speed on the right of the track. Direction: counter-clockwise
 *   (northern hemisphere) with 20° inflow.
 * - Rain (simulated storms only): R-CLIPER rain-rate profile (Tuleya et al. 2007) from the scenario
 *   file's per-frame values, a little heavier ahead and to the right of the track. Past storms have
 *   no rainfall in their files, so no rain is ever drawn for them.
 */
import { CATEGORY_COLOR } from '../api/model';

const EARTH_KM = 6371;
const KT_KPH_BACKEND = 1.852 * 0.93; // the backend's winds: JTWC 1-minute × 0.93

/** Point at a distance (km) and bearing (degrees clockwise from north). */
export function destination(lon: number, lat: number, bearingDeg: number, km: number): [number, number] {
  const p = (lat * Math.PI) / 180, l = (lon * Math.PI) / 180, b = (bearingDeg * Math.PI) / 180, d = km / EARTH_KM;
  const p2 = Math.asin(Math.sin(p) * Math.cos(d) + Math.cos(p) * Math.sin(d) * Math.cos(b));
  const l2 = l + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p), Math.cos(d) - Math.sin(p) * Math.sin(p2));
  return [(l2 * 180) / Math.PI, (p2 * 180) / Math.PI];
}

export function haversine(lon1: number, lat1: number, lon2: number, lat2: number) {
  const r = Math.PI / 180, dp = (lat2 - lat1) * r, dl = (lon2 - lon1) * r;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(lon1: number, lat1: number, lon2: number, lat2: number) {
  const r = Math.PI / 180, p1 = lat1 * r, p2 = lat2 * r, dl = (lon2 - lon1) * r;
  return ((Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * 180) / Math.PI + 360) % 360;
}

/* ---------------- wind ---------------- */
export interface WindVortex { vmax: number; rm: number; x: number; ext: number; heading: number; vf: number }

/** Lowest wind drawn, km/h: the bottom of PAGASA's Signal no. 1 wind range. */
export const WIND_FLOOR = 39;
/** Wind-speed bands (km/h), the same ranges as PAGASA's wind signals 1–5, coloured like the intensity classes. They are bands, not signals. */
export const WIND_BANDS = [
  { min: 185, label: '185+', color: CATEGORY_COLOR.STY },
  { min: 118, label: '118–184', color: CATEGORY_COLOR.TY },
  { min: 89, label: '89–117', color: CATEGORY_COLOR.STS },
  { min: 62, label: '62–88', color: CATEGORY_COLOR.TS },
  { min: WIND_FLOOR, label: '39–61', color: CATEGORY_COLOR.TD },
] as const;
export const windBand = (kph: number) => WIND_BANDS.find((b) => kph >= b.min) ?? null;

export function vortex(wind: number | null, lat: number, outerKm: number | null, thresholdKt: number | null, heading: number | null, speed: number | null): WindVortex | null {
  if (wind == null || wind < WIND_FLOOR) return null;
  const rm = Math.max(10, Math.min(120, 46.4 * Math.exp(-0.0155 * (wind / 3.6) + 0.0169 * Math.abs(lat))));
  const vOuter = (thresholdKt ?? 34) * KT_KPH_BACKEND;
  let x = 0.5;
  if (outerKm && outerKm > rm * 1.5 && wind > vOuter) x = Math.log(wind / vOuter) / Math.log(outerKm / rm);
  x = Math.max(0.3, Math.min(0.8, x));
  const ext = Math.min(800, rm * (wind / WIND_FLOOR) ** (1 / x));
  return { vmax: wind, rm, x, ext, heading: heading ?? 270, vf: speed ?? 0 };
}

/** Wind speed (km/h) at a distance r (km) and bearing (deg) from the centre. */
export function windAt(v: WindVortex, r: number, bearingDeg: number) {
  const sym = r < v.rm ? (v.vmax * r) / v.rm : v.vmax * (v.rm / r) ** v.x;
  const right = Math.cos(((bearingDeg - v.heading - 90) * Math.PI) / 180);
  return Math.max(0, sym + 0.5 * v.vf * right * Math.min(1, sym / (0.5 * v.vmax)));
}

/** Direction the wind blows towards (deg) at a point on bearing β from the centre: counter-clockwise, 20° inflow. */
export const windDirection = (bearingDeg: number) => (bearingDeg - 90 - 20 + 360) % 360;

/* ---------------- rain ---------------- */
export interface RainProfile { center: number; peak: number; rm: number; re: number; heading: number }
export const RAIN_COLORS: Record<string, string> = { light: '#a5d8ff', moderate: '#4dabf7', heavy: '#fcc419', extreme: '#f03e3e' };
/** Display floor (mm/h): lighter rain is not drawn. */
export const RAIN_FLOOR = 0.5;
export const RAIN_LEVELS = [
  { id: 'extreme', min: 15 }, { id: 'heavy', min: 7.5 }, { id: 'moderate', min: 2.5 }, { id: 'light', min: 0.1 },
] as const;
export const rainLevel = (mmh: number) => RAIN_LEVELS.find((l) => mmh >= l.min)?.id ?? null;

export function rainAt(p: RainProfile, r: number, bearingDeg: number) {
  const sym = r < p.rm ? p.center + ((p.peak - p.center) * r) / p.rm : p.peak * Math.exp(-(r - p.rm) / p.re);
  return sym * (1 + 0.3 * Math.cos(((bearingDeg - p.heading - 45) * Math.PI) / 180));
}
export const rainExtent = (p: RainProfile) => (p.peak * 1.3 <= RAIN_FLOOR ? 0 : p.rm + p.re * Math.log((p.peak * 1.3) / RAIN_FLOOR));

/** R-CLIPER profile from a wind (backend km/h), as risk/simulation.py rain_profile: for custom storms. */
export function rainProfileFromWind(kph: number): [number, number, number, number] {
  const kt = Math.max(kph, 0) / KT_KPH_BACKEND, u = 1 + (kt - 35) / 33, k = 25.4 / 24;
  return [Math.max(0, -1.1 + 3.96 * u) * k, Math.max(0, -1.6 + 4.8 * u) * k, Math.max(10, 64.5 - 13 * u), Math.max(60, 150 - 16 * u)];
}
export function rainRate(profile: [number, number, number, number], r: number) {
  const [t0, tm, rm, re] = profile;
  return r < rm ? t0 + ((tm - t0) * r) / rm : tm * Math.exp(-(r - rm) / re);
}

/* ---------------- textures ---------------- */
const cache = new Map<string, HTMLCanvasElement>();
function cached(key: string, draw: () => HTMLCanvasElement) {
  let c = cache.get(key);
  if (!c) { c = draw(); cache.set(key, c); if (cache.size > 80) cache.delete(cache.keys().next().value!); }
  return c;
}
const hex = (c: string) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

/** North-up picture of a field out to `ext` km, one colour per band. */
function fieldTexture(ext: number, value: (r: number, b: number) => number, colour: (v: number) => [number[], number] | null, size = 192) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - c) / c, dy = -(y + 0.5 - c) / c;
      const rn = Math.hypot(dx, dy);
      if (rn >= 1) continue;
      const col = colour(value(rn * ext, ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360));
      if (!col) continue;
      const i = (y * size + x) * 4;
      img.data[i] = col[0][0]; img.data[i + 1] = col[0][1]; img.data[i + 2] = col[0][2];
      img.data[i + 3] = Math.round(col[1] * 255 * Math.min(1, (1 - rn) * 8)); // soft rim
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

export function windTexture(v: WindVortex) {
  const key = `w${Math.round(v.vmax / 4)}|${Math.round(v.rm / 3)}|${Math.round(v.x * 20)}|${Math.round(v.heading / 15)}|${Math.round(v.vf / 5)}`;
  const bands = WIND_BANDS.map((b) => [b.min, hex(b.color)] as const);
  return cached(key, () => fieldTexture(v.ext, (r, b) => windAt(v, r, b), (s) => {
    const band = bands.find(([min]) => s >= min);
    return band ? [band[1] as number[], 0.42] : null;
  }));
}

export function rainTexture(p: RainProfile, ext: number) {
  const key = `r${Math.round(p.peak * 2)}|${Math.round(p.rm / 3)}|${Math.round(p.re / 5)}|${Math.round(p.heading / 15)}`;
  const cols = Object.fromEntries(Object.entries(RAIN_COLORS).map(([k, c]) => [k, hex(c)]));
  const alpha: Record<string, number> = { light: 0.3, moderate: 0.42, heavy: 0.55, extreme: 0.68 };
  return cached(key, () => fieldTexture(ext, (r, b) => rainAt(p, r, b), (mm) => {
    if (mm < RAIN_FLOOR) return null;
    const l = rainLevel(mm)!;
    return [cols[l], alpha[l]];
  }));
}
