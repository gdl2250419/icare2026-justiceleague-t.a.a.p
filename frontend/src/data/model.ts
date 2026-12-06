/**
 * Domain model and derived indicators.
 *
 * The "decision rules" (weights, thresholds) live here in one place and are shown in the
 * Method panel, as the hackathon's ethical-use guidance requires.
 */
import { ANALOG_CYCLONES, type AnalogCyclone } from './cyclones';
import { distanceToTrackKm } from '../lib/geo';
import { median, percentileRanks } from '../lib/stats';

/* ---------- raw shapes (match API_CONTRACT.md) ---------- */
export interface PovertyPoint { year: number; pct: number | null; ciLow: number | null; ciHigh: number | null; cv: number | null; poorPopK?: number; popEstK?: number; }
export interface LdrrmfPoint { year: number; appPhp: number; expPhp: number; qrfExpPhp: number; lgus: number; }
export interface ProvinceRaw {
  id: string; name: string; region: string;
  lat: number | null; lon: number | null; coordsSource: 'dpwh-median' | 'fallback' | 'none';
  popEstK: number | null;
  poverty: PovertyPoint[];
  ldrrmf: LdrrmfPoint[];
  ldrrmfPerCapita2023: number | null;
  ldrrmfUtil2023: number | null;
  floodCtrlPhp2016_2026: number;
  floodCtrlPerCapita: number | null;
}
export interface ProvincesPayload { generatedAt: string; sources: string[]; notes: Record<string, string>; provinces: ProvinceRaw[]; }

/* ---------- derived ---------- */
export interface AnalogHit { id: string; name: string; localName: string; year: number; distanceKm: number; }
export interface Province extends ProvinceRaw {
  poverty2023: number | null;
  povertyCv2023: number | null;
  /** 0..1, ILLUSTRATIVE, from analog tracks only */
  exposure: number;
  analogHits: AnalogHit[];
  /** percentile ranks, oriented so that 1 = worse */
  pPoverty: number; pBudgetGap: number; pExposure: number;
  priorityScore: number;
  priorityRank: number;
  lowPrecision: boolean;
}

export interface Weights { poverty: number; budget: number; exposure: number; }
export const DEFAULT_WEIGHTS: Weights = { poverty: 1, budget: 1, exposure: 1 };

/** Provinces within this distance of an analog track count as "exposed" to it. */
export const EXPOSURE_RADIUS_KM = 150;
/** PSA flags estimates with CV above 20% as low precision ("use with caution"). */
export const LOW_PRECISION_CV = 20;

/**
 * Illustrative exposure proxy: Σ over analog storms of (peak wind / 235) × max(0, 1 − d / 250 km),
 * rescaled to 0..1. It is NOT a hazard model. It only shows which provinces lie near recent
 * damaging tracks.
 */
export function exposureFor(lat: number, lon: number, storms: AnalogCyclone[] = ANALOG_CYCLONES) {
  let raw = 0;
  const hits: AnalogHit[] = [];
  for (const s of storms) {
    const d = distanceToTrackKm(lat, lon, s.track);
    raw += (s.peakWindKmh / 235) * Math.max(0, 1 - d / 250);
    if (d <= EXPOSURE_RADIUS_KM) hits.push({ id: s.id, name: s.name, localName: s.localName, year: s.year, distanceKm: Math.round(d) });
  }
  hits.sort((a, b) => a.distanceKm - b.distanceKm);
  return { raw, hits };
}

export function deriveProvinces(raw: ProvinceRaw[], w: Weights = DEFAULT_WEIGHTS): Province[] {
  const usable = raw.filter((p) => p.lat != null && p.lon != null);
  const exp = usable.map((p) => exposureFor(p.lat!, p.lon!));
  const maxRaw = Math.max(...exp.map((e) => e.raw), 1e-9);
  const pov = usable.map((p) => p.poverty.find((x) => x.year === 2023)?.pct ?? p.poverty.at(-1)?.pct ?? 0);
  const bud = usable.map((p) => p.ldrrmfPerCapita2023 ?? 0);
  const prPov = percentileRanks(pov);
  const prBud = percentileRanks(bud).map((x) => 1 - x); // low budget = worse
  const prExp = percentileRanks(exp.map((e) => e.raw));
  const wSum = w.poverty + w.budget + w.exposure || 1;

  const out: Province[] = usable.map((p, i) => {
    const p23 = p.poverty.find((x) => x.year === 2023);
    return {
      ...p,
      poverty2023: p23?.pct ?? null,
      povertyCv2023: p23?.cv ?? null,
      exposure: exp[i].raw / maxRaw,
      analogHits: exp[i].hits,
      pPoverty: prPov[i], pBudgetGap: prBud[i], pExposure: prExp[i],
      priorityScore: (w.poverty * prPov[i] + w.budget * prBud[i] + w.exposure * prExp[i]) / wSum,
      priorityRank: 0,
      lowPrecision: (p23?.cv ?? 0) > LOW_PRECISION_CV,
    };
  });
  [...out].sort((a, b) => b.priorityScore - a.priorityScore).forEach((p, i) => { p.priorityRank = i + 1; });
  return out;
}

/** National medians, used as the reference line in plain-language rationales. */
export function benchmarks(ps: Province[]) {
  return {
    povertyMedian: median(ps.map((p) => p.poverty2023 ?? 0)),
    budgetMedian: median(ps.map((p) => p.ldrrmfPerCapita2023 ?? 0)),
    utilMedian: median(ps.filter((p) => p.ldrrmfUtil2023 != null).map((p) => p.ldrrmfUtil2023!)),
  };
}

/** One-sentence, data-generated rationale for a priority area. */
export function rationale(p: Province, b: ReturnType<typeof benchmarks>): string[] {
  const out: string[] = [];
  if (p.poverty2023 != null) {
    const rel = p.poverty2023 >= b.povertyMedian ? `${(p.poverty2023 / b.povertyMedian).toFixed(1)}× the provincial median` : 'below the provincial median';
    out.push(`Poverty incidence ${p.poverty2023.toFixed(1)}% (2023), ${rel}.`);
  }
  if (p.ldrrmfPerCapita2023 != null) {
    const below = p.ldrrmfPerCapita2023 < b.budgetMedian;
    out.push(`Local disaster fund ₱${p.ldrrmfPerCapita2023.toLocaleString()} per person, ${below ? 'below' : 'above'} the ₱${Math.round(b.budgetMedian).toLocaleString()} median.`);
  }
  if (p.analogHits.length) {
    out.push(`Within ${EXPOSURE_RADIUS_KM} km of ${p.analogHits.length} analog track${p.analogHits.length > 1 ? 's' : ''}: ${p.analogHits.map((h) => `${h.name}/${h.localName} ${h.year}`).join(', ')}.`);
  } else {
    out.push('Not within 150 km of the analog tracks included here.');
  }
  if (p.ldrrmfUtil2023 != null && p.ldrrmfUtil2023 < 0.5) {
    out.push(`Spent only ${(p.ldrrmfUtil2023 * 100).toFixed(0)}% of its 2023 disaster fund, so capacity to spend may matter as much as the amount.`);
  }
  return out;
}

/** Suggested first action, chosen by which factor drives the score. Wording is deliberately modest. */
export function suggestedAction(p: Province): string {
  const util = p.ldrrmfUtil2023 ?? 1;
  if (p.pBudgetGap > 0.66 && util >= 0.5) return 'Review the adequacy of the disaster fund: the province spends what it has, but has little per person.';
  if (util < 0.5) return 'Support absorptive capacity (planning, procurement) before adding funds, since less than half of the current fund is spent.';
  if (p.pExposure > 0.66) return 'Prioritise pre-positioning and early-warning coverage along the analog storm corridors.';
  return 'Target social protection and pre-disaster cash transfers to poor households.';
}

export const fmtPhp = (n: number) =>
  n >= 1e9 ? `₱${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `₱${(n / 1e6).toFixed(1)}M` : `₱${Math.round(n).toLocaleString()}`;
