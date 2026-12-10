/**
 * Storm risk per region, for any storm the map plays (a backend scenario, a custom storm or a
 * replayed past storm), computed in the browser when the user presses play. Before that every region is neutral: no score, no colour.
 *
 * Each region's score (0-100) combines what this storm's forecast does there with what the most
 * similar past storms did, and scales it by the region's backend vulnerability:
 *
 *   hazard = 50% wind + 20% duration + 30% past storms              (each part 0-100)
 *   score  = hazard × (0.6 + 0.4 × vulnerability / 100)
 *
 * - wind: the strongest wind the region feels from the forecast (modified Rankine vortex from the
 *   storm's wind and its outer radius, so a larger storm reaches further: fields.ts vortex()),
 *   62 km/h (tropical-storm force) scores 0, 280 km/h scores 100 (risk/simulation.py WIND_RANGE).
 * - duration: hours the region feels 89 km/h or more (storm force; a slower or larger storm stays
 *   longer); 18 h scores 100.
 * - past storms: the storms matched on path, forward speed and intensity (risk/simulation.py
 *   similarity(): the panel's Past storms tab), weighted by similarity². Each counts with its land
 *   outcome if it crossed this region, 60% of it if it passed within 100 km, nothing otherwise.
 * - vulnerability: the backend's population exposure (factor B, 25 pts) and socioeconomic
 *   vulnerability (factor C, 20 pts), as risk/simulation.py weighs them. It scales the hazard: a
 *   region the storm does not reach scores 0 however vulnerable it is.
 *
 * This is a simulation aid. It does not change the backend's priority scores or classes.
 */
import type { RegionsResponse, SimulationAnalog } from '../api/contract.gen';
import type { AnyStorm, RegionView } from '../api/model';
import { distance, regionsOf } from './customStorm';
import { vortex, windAt } from './fields';

export type RiskLevel = 'Very high' | 'High' | 'Moderate' | 'Low';
export interface RegionRisk {
  psgc: string;
  score: number;          // 0-100, one decimal
  level: RiskLevel;
  color: string;
  parts: { wind: number; duration: number; analogs: number; vulnerability: number };
  feltWindKph: number;    // strongest wind felt in the region
  galeHours: number;      // hours at 89 km/h or more
  minDistanceKm: number;  // closest approach of the centre
  pastHits: string[];     // sids of the matched past storms that came within 100 km of the region
}
export type RiskMap = Map<string, RegionRisk>;

export const RISK_WEIGHTS = { wind: 0.5, duration: 0.2, analogs: 0.3 } as const;
const WIND_RANGE: [number, number] = [62, 280];
const STRONG_KPH = 89;        // storm-force wind (PAGASA's STS threshold, the start of Signal no. 3's range)
const DURATION_FULL_H = 18;
const STEP_H = 0.5;

export const RISK_LEVELS: { min: number; level: RiskLevel; color: string }[] = [
  { min: 60, level: 'Very high', color: '#d7263d' },
  { min: 40, level: 'High', color: '#f08a24' },
  { min: 20, level: 'Moderate', color: '#f4c542' },
  { min: 0, level: 'Low', color: '#7fd3c8' },
];
/** A region with no storm played yet. */
export const NEUTRAL_COLOR = '#8f98ab';
export const riskLevel = (score: number) => RISK_LEVELS.find((l) => score >= l.min) ?? RISK_LEVELS[RISK_LEVELS.length - 1];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;

/** storm: any storm the map can play (simulated, custom or a replayed past storm); analogs: the past storms matched to it. */
export function scoreRegionRisk(s: AnyStorm, matched: SimulationAnalog[], geo: RegionsResponse, model: RegionView[]): RiskMap {
  const regions = regionsOf(geo);
  const factors = new Map(model.map((r) => [r.psgc, r.factors]));

  // the track at a fine, even step (frames are every 3 h: up to 90 km apart for a fast storm)
  const steps: { lon: number; lat: number; wind: number | null; outer: number | null; heading: number; speed: number }[] = [];
  const h0 = s.hours[0], h1 = s.hours[s.hours.length - 1];
  for (let h = h0, k = 0; h <= h1 + 1e-9; h += STEP_H) {
    while (k < s.hours.length - 2 && s.hours[k + 1] < h) k++;
    const span = s.hours[k + 1] - s.hours[k] || 1, f = clamp01((h - s.hours[k]) / span);
    const w0 = s.wind_kph[k], w1 = s.wind_kph[k + 1], o0 = s.outer_radius_km[k], o1 = s.outer_radius_km[k + 1];
    steps.push({
      lon: lerp(s.lon[k], s.lon[k + 1], f), lat: lerp(s.lat[k], s.lat[k + 1], f),
      wind: w0 == null || w1 == null ? w0 ?? w1 : lerp(w0, w1, f),
      outer: o0 == null || o1 == null ? o0 ?? o1 : lerp(o0, o1, f),
      heading: s.heading_deg[k] ?? 270, speed: s.speed_kph[k] ?? 0,
    });
  }

  // past storms: similarity² weights, as risk/simulation.py weighs its analogs
  const analogs = matched.map((a) => ({ sid: a.sid, w: (a.similarity.score / 100) ** 2, outcome: a.land_outcome, crossed: new Set(a.crossed_regions), near: new Set(a.regions_within_100km) }));
  const wSum = analogs.reduce((t, a) => t + a.w, 0);

  const out: RiskMap = new Map();
  for (const r of regions) {
    let felt = 0, gale = 0, minD = Infinity;
    for (const p of steps) {
      const d = distance(r, p.lon, p.lat, 900);
      if (d < minD) minD = d;
      const v = vortex(p.wind, p.lat, p.outer, s.outer_threshold_kt, p.heading, p.speed);
      if (!v || d > v.ext) continue;
      const w = windAt(v, Math.max(d, 1), p.heading + 90); // right of track: the stronger side, as a region's worst case
      if (w > felt) felt = w;
      if (w >= STRONG_KPH) gale += STEP_H;
    }
    const wind = 100 * clamp01((felt - WIND_RANGE[0]) / (WIND_RANGE[1] - WIND_RANGE[0]));
    const duration = 100 * clamp01(gale / DURATION_FULL_H);
    const past = wSum ? analogs.reduce((t, a) => t + a.w * a.outcome * (a.crossed.has(r.psgc) ? 1 : a.near.has(r.psgc) ? 0.6 : 0), 0) / wSum : 0;
    const f = (id: string) => factors.get(r.psgc)?.find((x) => x.factor_id === id)?.factor_score ?? 0;
    const vulnerability = (25 * f('B') + 20 * f('C')) / 45;
    const hazard = RISK_WEIGHTS.wind * wind + RISK_WEIGHTS.duration * duration + RISK_WEIGHTS.analogs * past;
    const score = Math.round(hazard * (0.6 + 0.4 * vulnerability / 100) * 10) / 10;
    const lv = riskLevel(score);
    out.set(r.psgc, {
      psgc: r.psgc, score, level: lv.level, color: lv.color,
      parts: { wind: Math.round(wind), duration: Math.round(duration), analogs: Math.round(past), vulnerability: Math.round(vulnerability) },
      feltWindKph: Math.round(felt), galeHours: gale, minDistanceKm: Math.round(minD),
      pastHits: analogs.filter((a) => a.near.has(r.psgc) || a.crossed.has(r.psgc)).map((a) => a.sid),
    });
  }
  return out;
}
