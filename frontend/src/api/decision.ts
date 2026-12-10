/**
 * Helpers for the decision guidance (/api/decision, risk/decision.py): formatting, agency names, and
 * the storm action windows, which apply the backend's stages and conditions to a storm's hours to
 * impact (the same rule for Amihan, Bagwis and a custom storm). No score is recomputed here.
 */
import type { DecisionRegion, DecisionResponse, StormStage } from './contract.gen';

export type Guide = DecisionResponse;

export const fmtCount = (n: number | null | undefined) => (n == null ? '–' : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString('en-PH'));

export function agencyName(g: Guide | null | undefined, id: string) {
  return g?.agencies.find((a) => a.id === id)?.name ?? id;
}

/** The region fields a storm view has (a simulated scenario's or a custom storm's region rows). */
export interface StormRegion {
  region_psgc: string; region_short: string; within_100km: boolean; crossed: boolean; in_cone: boolean;
  hours_after_t0: number | null; rain_level: string | null; max_center_wind_kph: number | null;
  storm_impact: { score: number; level: 'Severe' | 'High' | 'Moderate' | 'Low'; rank: number };
}
export interface WindowAction { id: string; title: string; agencies: string[] }
export interface Window { stage: StormStage; due: number; status: 'passed' | 'now' | 'next' | 'later'; actions: WindowAction[] }
export interface RegionPlan { region: StormRegion; guide: DecisionRegion | undefined; impact: number; windows: Window[]; lateAtT0: number; openNow: number }

function holds(cond: string, s: StormRegion, g: DecisionRegion | undefined) {
  const heavy = s.rain_level === 'heavy' || s.rain_level === 'extreme';
  switch (cond) {
    case 'within_100km': return s.within_100km;
    case 'direct_hit': return s.crossed;
    case 'heavy_rain': return heavy;
    case 'severe': return s.crossed || heavy;
    case 'poverty': return !!g?.flags.poverty;
    case 'weak_housing': return !!g?.flags.weak_housing;
    case 'surge': return !!g?.flags.surge;
    default: return false;
  }
}

/**
 * For each region within 100 km: the hour it is reached (hours after T0), and per stage the hour its
 * actions are due (impact − hours before). At storm time `now` (hours after T0) a stage is current
 * from its due time until the next stage is due ('now'), 'passed' after that, 'next' if due within
 * 12 h, else 'later'. A stage due before T0 was already late
 * when the advisory came out: its actions must be compressed into the time left.
 */
export function stormPlan(guide: Guide, regions: StormRegion[], now: number): RegionPlan[] {
  const byCode = new Map(guide.regions.map((r) => [r.region_psgc, r]));
  return regions.filter((s) => s.within_100km && s.hours_after_t0 != null).map((s) => {
    const g = byCode.get(s.region_psgc), impact = s.hours_after_t0!;
    const open = guide.storm_stages.map((stage) => ({
      stage, due: impact - stage.hours_before,
      actions: stage.actions.filter((a) => a.when.every((c) => holds(c, s, g))).map(({ id, title, agencies }) => ({ id, title, agencies })),
    })).filter((w) => w.actions.length);
    // a window is current from its due time until the next one is due (the last one: until impact)
    const windows: Window[] = open.map((w, k) => {
      const until = open[k + 1]?.due ?? impact;
      const status: Window['status'] = now >= until ? 'passed' : w.due <= now ? 'now' : w.due - now <= 12 ? 'next' : 'later';
      return { ...w, status };
    });
    return { region: s, guide: g, impact, windows, lateAtT0: windows.filter((w) => w.due < 0).length, openNow: windows.filter((w) => w.status === 'now').length };
  }).sort((a, b) => a.impact - b.impact);
}

export const fmtLead = (h: number) => (h <= 0 ? 'now' : h < 1 ? `${Math.round(h * 60)} min` : `${Math.round(h)} h`);

/** Storm impact levels (risk/simulation.py IMPACT_LEVELS): colour and text ink, darkest = most severe. */
export const IMPACT_STYLE: Record<string, { color: string; ink: string }> = {
  Severe: { color: '#7a0b12', ink: '#ffffff' },
  High: { color: '#c62828', ink: '#ffffff' },
  Moderate: { color: '#ef8a3a', ink: '#2a1300' },
  Low: { color: '#d9d4cc', ink: '#2a2a2a' },
};

/** Due time relative to the advisory (T0), for a plan read before the storm starts playing. */
export const fmtDue = (h: number) => (h < 0 ? `T${Math.round(h)} h` : h === 0 ? 'T0' : `T+${Math.round(h)} h`);
