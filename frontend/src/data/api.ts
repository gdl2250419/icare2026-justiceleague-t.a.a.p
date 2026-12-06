/**
 * Data access layer: the only place the UI gets data from.
 *
 * - With no VITE_API_BASE set (the demo default), it serves the bundled mock data derived from
 *   the repo datasets. It works fully offline.
 * - With VITE_API_BASE=https://api.example.org it calls the back end described in
 *   API_CONTRACT.md, falling back to the bundled data if a request fails. The live demo can
 *   never break because the network did.
 */
import provincesJson from './generated/provinces.json';
import { ANALOG_CYCLONES, FORECAST_SCENARIOS, type AnalogCyclone, type ForecastScenario } from './cyclones';
import type { ProvincesPayload } from './model';

const API_BASE: string | undefined = import.meta.env.VITE_API_BASE;

/** Small artificial latency keeps loading states honest in dev, and stays well under the 400 ms Doherty threshold. */
const MOCK_LATENCY_MS = 120;
const delay = <T,>(v: T) => new Promise<T>((r) => setTimeout(() => r(v), MOCK_LATENCY_MS));

async function getJson<T>(path: string, fallback: () => T): Promise<T> {
  if (!API_BASE) return delay(fallback());
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(`${API_BASE}${path}`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`[api] ${path} failed, using bundled data`, err);
    return fallback();
  }
}

export const api = {
  /** GET /api/provinces */
  provinces: () => getJson<ProvincesPayload>('/api/provinces', () => provincesJson as unknown as ProvincesPayload),
  /** GET /api/cyclones/analogs */
  analogs: () => getJson<AnalogCyclone[]>('/api/cyclones/analogs', () => ANALOG_CYCLONES),
  /** GET /api/cyclones/scenarios */
  scenarios: () => getJson<ForecastScenario[]>('/api/cyclones/scenarios', () => FORECAST_SCENARIOS),
  isMock: !API_BASE,
};
