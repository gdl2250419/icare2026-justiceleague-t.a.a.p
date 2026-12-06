/** Pure helpers shared by the 3D scene, the 2D fallback and the impact panel. */
import type { AnalogCyclone, ForecastScenario, TrackPoint } from '../data/cyclones';
import { coneRadiusKm, distanceToTrackKm, haversineKm, interpolateTrack, windRadiusKm } from '../lib/geo';
import type { Province } from '../data/model';

/** Builds the SYNTHETIC scenario track by shifting its analog. */
export function scenarioTrack(s: ForecastScenario, analogs: AnalogCyclone[]): TrackPoint[] {
  const base = analogs.find((a) => a.id === s.basedOn) ?? analogs[0];
  return base.track.map((p) => ({ ...p, lat: p.lat + s.shift[0], lon: p.lon + s.shift[1] }));
}

/** Samples a track every `step` hours, for smooth cones and tubes. */
export function sampleTrack(track: TrackPoint[], step = 1): TrackPoint[] {
  const out: TrackPoint[] = [];
  const end = track[track.length - 1].t;
  for (let t = track[0].t; t <= end + 1e-9; t += step) out.push(interpolateTrack(track, t));
  return out;
}

/** Cone polygon (lon/lat ring) from left and right offsets of the sampled track. */
export function conePolygon(track: TrackPoint[]): [number, number][] {
  const s = sampleTrack(track, 1);
  const left: [number, number][] = [], right: [number, number][] = [];
  for (let i = 0; i < s.length; i++) {
    const a = s[Math.max(0, i - 1)], b = s[Math.min(s.length - 1, i + 1)];
    const kx = 111.32 * Math.cos((s[i].lat * Math.PI) / 180), ky = 110.57;
    let dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * ky;
    const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const r = coneRadiusKm(s[i].t - s[0].t);
    left.push([s[i].lon + (-dy * r) / kx, s[i].lat + (dx * r) / ky]);
    right.push([s[i].lon + (dy * r) / kx, s[i].lat + (-dx * r) / ky]);
  }
  // round cap at the end
  const last = s[s.length - 1], rEnd = coneRadiusKm(last.t - s[0].t);
  const kx = 111.32 * Math.cos((last.lat * Math.PI) / 180);
  const cap: [number, number][] = [];
  const ang0 = Math.atan2(left[left.length - 1][1] - last.lat, (left[left.length - 1][0] - last.lon) * kx / 110.57);
  for (let k = 1; k < 12; k++) {
    const a = ang0 - (Math.PI * k) / 12;
    cap.push([last.lon + (Math.cos(a) * rEnd) / kx, last.lat + (Math.sin(a) * rEnd) / 110.57]);
  }
  return [...left, ...cap, ...right.reverse()];
}

export interface ImpactRow { p: Province; distanceKm: number; inWindNow: boolean; }

/**
 * Provinces whose representative point lies within the damaging-wind radius of the track
 * traversed so far. A screening heuristic only, not an impact model.
 */
export function impactsAt(track: TrackPoint[], t: number, provinces: Province[], medianBudget: number) {
  const now = interpolateTrack(track, t);
  const done = [...track.filter((p) => p.t <= t), now];
  const rows: ImpactRow[] = [];
  for (const p of provinces) {
    if (p.lat == null || p.lon == null) continue;
    const d = done.length > 1 ? distanceToTrackKm(p.lat, p.lon, done) : distanceToTrackKm(p.lat, p.lon, [now, now]);
    const dNow = distanceToTrackKm(p.lat, p.lon, [now, now]);
    const inWindNow = dNow <= windRadiusKm(now.wind);
    if (d <= 110 || inWindNow) rows.push({ p, distanceKm: Math.round(d), inWindNow });
  }
  rows.sort((a, b) => b.p.priorityScore - a.p.priorityScore);
  const poorK = rows.reduce((s, r) => s + (r.p.poverty.find((x) => x.year === 2023)?.poorPopK ?? 0), 0);
  const underFunded = rows.filter((r) => (r.p.ldrrmfPerCapita2023 ?? Infinity) < medianBudget).length;
  return { now, rows, poorK, underFunded };
}

/**
 * Where and when a track passes closest to a set of provinces (e.g. one region).
 * Uses the province centres, so it is a screening figure, not a landfall point.
 */
export function closestPass(track: TrackPoint[], ps: Province[]) {
  let best: { km: number; t: number; p: Province } | null = null;
  for (const s of sampleTrack(track, 0.5)) {
    for (const p of ps) {
      if (p.lat == null || p.lon == null) continue;
      const km = haversineKm(p.lat, p.lon, s.lat, s.lon);
      if (!best || km < best.km) best = { km, t: s.t, p };
    }
  }
  return best;
}

/** PAGASA tropical cyclone categories (10-min sustained wind, km/h). */
export function stormCategory(wind: number) {
  if (wind >= 185) return { short: 'STY', name: 'Super typhoon', color: '#e5484d' };
  if (wind >= 118) return { short: 'TY', name: 'Typhoon', color: '#ff7a45' };
  if (wind >= 89) return { short: 'STS', name: 'Severe tropical storm', color: '#ffb020' };
  if (wind >= 62) return { short: 'TS', name: 'Tropical storm', color: '#ffd166' };
  return { short: 'TD', name: 'Tropical depression', color: '#7fd3c8' };
}

/** Damaging-wind radius at a track point: the storm's own radius when the data has one, else the illustrative rule. */
export const radiusAt = (p: TrackPoint) => p.r ?? windRadiusKm(p.wind);

/**
 * Impact screening that uses each storm's own wind radius (IBTrACS tracks carry one per point):
 * a province is "reached" once its centre has been inside the damaging-wind radius at any time so
 * far, and "in the wind field now" if it is inside the radius at time t. Same output shape as
 * impactsAt, so the region card and bar work with either.
 */
export function swathAt(track: TrackPoint[], t: number, provinces: Province[]) {
  const now = interpolateTrack(track, t);
  const samples = [...sampleTrack(track, 1).filter((p) => p.t < t), now];
  const rNow = radiusAt(now);
  const rows: ImpactRow[] = [];
  for (const p of provinces) {
    if (p.lat == null || p.lon == null) continue;
    let best = Infinity, reached = false;
    for (const s of samples) {
      const d = haversineKm(p.lat, p.lon, s.lat, s.lon);
      if (d < best) best = d;
      if (!reached && d <= radiusAt(s)) reached = true;
    }
    const dNow = haversineKm(p.lat, p.lon, now.lat, now.lon);
    const inWindNow = rNow > 0 && dNow <= rNow;
    if (reached || inWindNow) rows.push({ p, distanceKm: Math.round(best), inWindNow });
  }
  rows.sort((a, b) => b.p.priorityScore - a.p.priorityScore);
  const poorK = rows.reduce((s, r) => s + (r.p.poverty.find((x) => x.year === 2023)?.poorPopK ?? 0), 0);
  return { now, rows, poorK, underFunded: 0 };
}

/** The band swept by the damaging-wind radius along the whole track (lon/lat ring), for past storms. */
export function swathPolygon(track: TrackPoint[]): [number, number][] {
  const s = sampleTrack(track, 1);
  const left: [number, number][] = [], right: [number, number][] = [];
  for (let i = 0; i < s.length; i++) {
    const a = s[Math.max(0, i - 1)], b = s[Math.min(s.length - 1, i + 1)];
    const kx = 111.32 * Math.cos((s[i].lat * Math.PI) / 180), ky = 110.57;
    let dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * ky;
    const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const r = Math.max(8, radiusAt(s[i]));
    left.push([s[i].lon + (-dy * r) / kx, s[i].lat + (dx * r) / ky]);
    right.push([s[i].lon + (dy * r) / kx, s[i].lat + (-dx * r) / ky]);
  }
  return [...left, ...right.reverse()];
}
