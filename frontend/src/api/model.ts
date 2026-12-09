/**
 * Joins and display helpers over the backend's responses. Nothing here computes a score, a class,
 * a rank or a threshold: those come from the backend (risk/run.py) and are shown as given.
 * The only work done here is joining files on region_psgc, ordering, and formatting numbers.
 */
import { useMemo } from 'react';
import { combine, useResource } from './client';
import type {
  FactorResult, FundingRow, IndicatorResult, MethodologyResponse, PriorityClass, RegionalPriority, SimulationAnalog, SimulationResponse,
  SimulationStorm, StormResponse, StormsIndexResponse,
} from './contract.gen';

/** A storm the map can draw: a past storm (/api/storms/<sid>) or a HYPOTHETICAL one (/api/simulation/<id> or a custom storm), same shape. */
export type AnyStorm = StormResponse | SimulationStorm;

/**
 * Where storm data comes from. Kept apart everywhere (picker groups, tags, file folders):
 * - historical: NOAA IBTrACS tracks via the backend (/api/storms, data/ui/storms)
 * - simulated: fictional storms (/api/simulation, data/ui/simulation, or a custom storm built in the browser)
 * - forecast: reserved for a real forecast feed; none is connected, so the app never shows one
 */
export type DataClass = 'historical' | 'simulated' | 'forecast';
export const dataClass = (s: AnyStorm): DataClass => (s.size_source === 'SIM' ? 'simulated' : 'historical');

/** Simulated rain-rate profile per storm frame (R-CLIPER), from a scenario file or a custom storm. */
export type RainField = SimulationResponse['rain'];

/**
 * A simulated storm as the panel and the map use it: a backend scenario (Amihan, Bagwis) or a custom
 * storm built in the browser. A custom storm has no risk score (its past storms are matched in the browser): scores
 * are computed by the backend for the preconfigured scenarios only.
 */
export type SimView = Omit<SimulationResponse, 'risk' | 'analogs' | 'controls'> & {
  risk: SimulationResponse['risk'] | null; analogs: SimulationAnalog[]; controls: SimulationResponse['controls'] | null; custom: boolean;
};

/** Colour per backend class (sequential lightness, so it also reads in greyscale and for colour-blind viewers). */
export const CLASS_STYLE: Record<PriorityClass, { color: string; ink: string; short: string }> = {
  'High Priority': { color: '#a50f15', ink: '#ffffff', short: 'High' },
  'Moderate Priority': { color: '#ef6548', ink: '#0f1b2d', short: 'Moderate' },
  'Lower Priority': { color: '#fdd49e', ink: '#0f1b2d', short: 'Lower' },
  Unclassified: { color: '#aab2c2', ink: '#0f1b2d', short: 'Unclassified' },
};
export const CLASS_ORDER: PriorityClass[] = ['High Priority', 'Moderate Priority', 'Lower Priority', 'Unclassified'];

/** Category colours for the PAGASA scale codes the backend uses. */
export const CATEGORY_COLOR: Record<string, string> = { TD: '#7fb7e6', TS: '#4fc3a1', STS: '#f4c542', TY: '#f08a24', STY: '#d7263d' };
export const categoryColor = (code: string | null | undefined) => (code ? CATEGORY_COLOR[code] ?? '#c8d0dc' : '#c8d0dc');

export interface RegionView {
  psgc: string;
  priority: RegionalPriority;
  factors: FactorResult[];
  indicators: IndicatorResult[];
  funding: FundingRow[]; // by fiscal year, oldest first
}

/** Everything the model produced, joined per region and ordered by the backend's rank (unranked last). */
export function useModel() {
  const priority = useResource('/api/priority');
  const factors = useResource('/api/factors');
  const indicators = useResource('/api/indicators');
  const funding = useResource('/api/funding');
  const methodology = useResource('/api/methodology');
  const state = combine(priority, factors, indicators, funding, methodology);
  // rebuilt only when a response actually changes, so the map and memoised views stay put
  const regions = useMemo<RegionView[]>(() => {
    if (!priority.data || !factors.data || !indicators.data || !funding.data) return [];
    const by = <T extends { region_psgc: string }>(rows: T[]) => {
      const m = new Map<string, T[]>();
      for (const r of rows) m.set(r.region_psgc, [...(m.get(r.region_psgc) ?? []), r]);
      return m;
    };
    const f = by(factors.data.data), i = by(indicators.data.data), fu = by(funding.data.data);
    return priority.data.data.map((p) => ({
      psgc: p.region_psgc, priority: p,
      factors: (f.get(p.region_psgc) ?? []).sort((a, b) => a.factor_id.localeCompare(b.factor_id)),
      indicators: (i.get(p.region_psgc) ?? []).sort((a, b) => a.indicator_id.localeCompare(b.indicator_id)),
      funding: (fu.get(p.region_psgc) ?? []).sort((a, b) => a.fiscal_year - b.fiscal_year),
    })).sort(byRank);
  }, [priority.data, factors.data, indicators.data, funding.data]);
  return {
    ...state, regions,
    header: priority.data ? { model: priority.data.model_version, schema: priority.data.schema_version, at: priority.data.calculation_timestamp } : null,
    methodology: methodology.data?.data ?? null,
  };
}

export const byRank = (a: RegionView, b: RegionView) =>
  (a.priority.priority_rank ?? Infinity) - (b.priority.priority_rank ?? Infinity) || a.priority.region_name.localeCompare(b.priority.region_name);

export type Methodology = MethodologyResponse['data'];
export type StormIndex = StormsIndexResponse;

/* ---------- formatting (display only; values are never changed) ---------- */
export const fmtScore = (v: number | null | undefined) => (v == null ? '—' : v.toFixed(1));
export const fmtNum = (v: number | null | undefined, digits = 0) => (v == null ? '—' : v.toLocaleString('en-PH', { maximumFractionDigits: digits, minimumFractionDigits: digits }));
export const fmtPhp = (v: number | null | undefined, digits = 0) => (v == null ? '—' : `₱${fmtNum(v, digits)}`);
export const fmtPhpBig = (v: number | null | undefined) => {
  if (v == null) return '—';
  const a = Math.abs(v);
  return a >= 1e9 ? `₱${(v / 1e9).toFixed(2)} billion` : a >= 1e6 ? `₱${(v / 1e6).toFixed(1)} million` : fmtPhp(v);
};
export const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC', timeZoneName: 'short' });
};
export const fmtDay = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—');
/** Raw indicator value with the backend's own unit. */
export const fmtRaw = (v: number | null, unit: string) => {
  if (v == null) return '—';
  const digits = Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  return `${fmtNum(v, digits)} ${unit}`;
};

/** "Local (International)" when the backend has both names, else whichever it has. */
export const stormTitle = (s: { name: string | null; local_name: string | null; peak_category: string | null }) =>
  s.local_name && s.name ? `${s.local_name} (${s.name})` : s.local_name ?? s.name ?? `Unnamed ${s.peak_category === 'TD' || !s.peak_category ? 'depression' : 'storm'}`;
