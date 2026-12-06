/** Geographic helpers: distances and track interpolation. */
import type { TrackPoint } from '../data/cyclones';

const R = 6371; // km
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = rad(lat2 - lat1), dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Minimum distance (km) from a point to a polyline. Uses a local flat approximation, fine at < 500 km. */
export function distanceToTrackKm(lat: number, lon: number, track: { lat: number; lon: number }[]): number {
  const kx = 111.32 * Math.cos(rad(lat)), ky = 110.57;
  let best = Infinity;
  for (let i = 0; i < track.length - 1; i++) {
    const ax = (track[i].lon - lon) * kx, ay = (track[i].lat - lat) * ky;
    const bx = (track[i + 1].lon - lon) * kx, by = (track[i + 1].lat - lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + t * dx, py = ay + t * dy;
    best = Math.min(best, Math.hypot(px, py));
  }
  return best;
}

/** Linear interpolation of a track at time t (hours). Clamps to the ends. */
export function interpolateTrack(track: TrackPoint[], t: number): TrackPoint {
  if (t <= track[0].t) return track[0];
  const last = track[track.length - 1];
  if (t >= last.t) return last;
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i], b = track[i + 1];
    if (t >= a.t && t <= b.t) {
      const f = (t - a.t) / (b.t - a.t);
      const p: TrackPoint = { t, lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, wind: a.wind + (b.wind - a.wind) * f };
      if (a.r != null && b.r != null) p.r = a.r + (b.r - a.r) * f;
      if (a.pres != null && b.pres != null) p.pres = a.pres + (b.pres - a.pres) * f;
      return p;
    }
  }
  return last;
}

/**
 * Illustrative uncertainty-cone radius (km) at a lead time (hours). Grows roughly linearly with
 * lead time, the same shape as official forecast cones. The coefficients are ILLUSTRATIVE and are
 * not a calibrated error statistic.
 */
export const coneRadiusKm = (leadHours: number) => 40 + 3.2 * Math.max(0, leadHours);

/**
 * Illustrative damaging-wind radius (km) for a given sustained wind, used only to decide which
 * provinces are highlighted as "in the wind field" during the simulation.
 */
export const windRadiusKm = (windKmh: number) => Math.max(60, Math.min(180, windKmh * 0.6));
