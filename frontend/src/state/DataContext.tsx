/**
 * Loads data once, derives indicators, and shares them app-wide.
 * Doherty Threshold: data is fetched once at start-up and every view after that renders from
 * memory, so navigation responds in well under 400 ms.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../data/api';
import { benchmarks, deriveProvinces, DEFAULT_WEIGHTS, type Province, type ProvincesPayload, type Weights } from '../data/model';
import type { AnalogCyclone, ForecastScenario } from '../data/cyclones';

type Status = 'loading' | 'ready' | 'error';
interface Ctx {
  status: Status;
  error?: string;
  retry: () => void;
  payload?: ProvincesPayload;
  provinces: Province[];
  bench: ReturnType<typeof benchmarks>;
  analogs: AnalogCyclone[];
  scenarios: ForecastScenario[];
  weights: Weights;
  setWeights: (w: Weights) => void;
  isMock: boolean;
}

const DataCtx = createContext<Ctx | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState<string>();
  const [payload, setPayload] = useState<ProvincesPayload>();
  const [analogs, setAnalogs] = useState<AnalogCyclone[]>([]);
  const [scenarios, setScenarios] = useState<ForecastScenario[]>([]);
  const [weights, setWeights] = useState<Weights>(DEFAULT_WEIGHTS);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setStatus('loading');
    Promise.all([api.provinces(), api.analogs(), api.scenarios()])
      .then(([p, a, s]) => {
        if (!alive) return;
        setPayload(p); setAnalogs(a); setScenarios(s); setStatus('ready');
      })
      .catch((e: unknown) => { if (alive) { setError(String(e)); setStatus('error'); } });
    return () => { alive = false; };
  }, [attempt]);

  const provinces = useMemo(() => (payload ? deriveProvinces(payload.provinces, weights) : []), [payload, weights]);
  const bench = useMemo(() => benchmarks(provinces.length ? provinces : []), [provinces]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const value: Ctx = { status, error, retry, payload, provinces, bench, analogs, scenarios, weights, setWeights, isMock: api.isMock };
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>;
}

export function useData() {
  const c = useContext(DataCtx);
  if (!c) throw new Error('useData must be used inside <DataProvider>');
  return c;
}
