/**
 * The only way the UI gets data: HTTP calls to the backend's read-only API (api/server.py).
 *
 * - No bundled data, no mock responses, no fallback values. If the backend does not answer, the
 *   view says so (error state); if it answered before, the last answer stays on screen, marked
 *   stale, until a retry succeeds.
 * - Every response type comes from contract.gen.ts, generated from the backend's JSON Schemas.
 * - Responses are cached per path and revalidated with ETags when the window regains focus, so a
 *   rebuilt backend (python -m risk.run) shows up without a reload. Doherty Threshold: after the
 *   first load, moving between pages renders from memory.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type {
  DecisionResponse, FactorResultsResponse, FundingComparisonResponse, HealthResponse, IndicatorResultsResponse, MethodologyResponse,
  RegionalPriorityResponse, RegionsResponse, SimulationAnalogsResponse, SimulationIndexResponse, SimulationResponse, StormResponse, StormsIndexResponse, ValidationReportResponse,
} from './contract.gen';

const BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');
const TIMEOUT_MS = 15_000;

/** Endpoint paths and their response types, one place. */
export const endpoints = {
  health: '/api/health',
  priority: '/api/priority',
  factors: '/api/factors',
  indicators: '/api/indicators',
  funding: '/api/funding',
  methodology: '/api/methodology',
  validation: '/api/validation',
  regions: '/api/regions',
  storms: '/api/storms',
  storm: (sid: string) => `/api/storms/${encodeURIComponent(sid)}`,
  simulation: '/api/simulation',
  scenario: (id: string) => `/api/simulation/${encodeURIComponent(id)}`,
  analogs: '/api/simulation/analogs',
  decision: '/api/decision',
} as const;

export interface Responses {
  '/api/health': HealthResponse;
  '/api/priority': RegionalPriorityResponse;
  '/api/factors': FactorResultsResponse;
  '/api/indicators': IndicatorResultsResponse;
  '/api/funding': FundingComparisonResponse;
  '/api/methodology': MethodologyResponse;
  '/api/validation': ValidationReportResponse;
  '/api/regions': RegionsResponse;
  '/api/storms': StormsIndexResponse;
  '/api/simulation': SimulationIndexResponse;
  '/api/decision': DecisionResponse;
}

export class ApiError extends Error {
  readonly kind: 'network' | 'timeout' | 'not_built' | 'not_found' | 'http' | 'invalid';
  readonly status?: number;
  constructor(kind: ApiError['kind'], message: string, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

export interface Resource<T> {
  status: 'idle' | 'loading' | 'ready' | 'error';
  data?: T;
  error?: ApiError;
  /** true when data is shown but the latest refresh failed */
  stale: boolean;
  fetchedAt?: number;
}

interface Entry extends Resource<unknown> { etag?: string; inflight?: Promise<void> }
const cache = new Map<string, Entry>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const IDLE: Resource<never> = { status: 'idle', stale: false };

async function request(path: string, etag?: string): Promise<{ data?: unknown; etag?: string; notModified: boolean }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { signal: ctrl.signal, headers: etag ? { 'If-None-Match': etag } : {} });
  } catch {
    throw ctrl.signal.aborted
      ? new ApiError('timeout', `The backend did not answer within ${TIMEOUT_MS / 1000} s (${path}).`)
      : new ApiError('network', `Cannot reach the backend API (${path}). Is \`python -m api.server\` running?`);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 304) return { notModified: true };
  let body: unknown = null;
  try { body = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) {
    const err = (body as { error?: string; hint?: string } | null)?.error;
    if (err === 'not_built') throw new ApiError('not_built', `The backend has not produced ${path} yet. ${(body as { hint?: string }).hint ?? ''}`.trim(), res.status);
    if (err === 'api_unreachable') throw new ApiError('network', `Cannot reach the backend API (${path}). ${(body as { hint?: string }).hint ?? ''}`.trim(), res.status);
    // an API server started before the simulation routes existed answers 404 with no hint: say how to fix it
    if (res.status === 404 && path.startsWith('/api/simulation')) throw new ApiError('not_found', `The running API server does not serve ${path}. It was probably started before this route was added: restart it (npm run dev from the repo root) and reload.`, 404);
    if (res.status === 404) throw new ApiError('not_found', `The backend has no ${path}.`, 404);
    // the Vite proxy answers 500/502/504 when the backend process is down
    if (res.status >= 500 && body === null) throw new ApiError('network', `Cannot reach the backend API (${path}). Is \`python -m api.server\` running?`, res.status);
    throw new ApiError('http', `The backend answered HTTP ${res.status} for ${path}.`, res.status);
  }
  if (body === null || typeof body !== 'object') throw new ApiError('invalid', `The backend sent something that is not JSON for ${path}.`);
  return { data: body, etag: res.headers.get('ETag') ?? undefined, notModified: false };
}

function load(path: string): Promise<void> {
  const prev = cache.get(path);
  if (prev?.inflight) return prev.inflight;
  const entry: Entry = prev ? { ...prev } : { status: 'loading', stale: false };
  if (!prev?.data) entry.status = 'loading';
  const p = request(path, prev?.data ? prev.etag : undefined)
    .then((r) => {
      const cur = cache.get(path)!;
      cache.set(path, { ...cur, inflight: undefined, status: 'ready', stale: false, error: undefined, fetchedAt: Date.now(),
        ...(r.notModified ? {} : { data: r.data, etag: r.etag }) });
    })
    .catch((e: unknown) => {
      const err = e instanceof ApiError ? e : new ApiError('network', String(e));
      const cur = cache.get(path)!;
      // keep what we had, and say it may be out of date; never replace it with invented values
      cache.set(path, cur.data ? { ...cur, inflight: undefined, status: 'ready', stale: true, error: err } : { status: 'error', stale: false, error: err });
    })
    .finally(emit);
  entry.inflight = p;
  cache.set(path, entry);
  emit();
  return p;
}

/** Refetch everything already loaded (ETag revalidation: unchanged files cost a 304). */
export function revalidateAll() { for (const path of cache.keys()) load(path); }
if (typeof window !== 'undefined') {
  window.addEventListener('focus', revalidateAll);
  window.addEventListener('online', revalidateAll);
}

function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

/** One backend resource. Pass null to load nothing (e.g. no storm picked yet). */
export function useResource<P extends keyof Responses>(path: P): Resource<Responses[P]> & { retry: () => void };
export function useResource<T>(path: string | null): Resource<T> & { retry: () => void };
export function useResource(path: string | null) {
  const read = () => (path ? cache.get(path) ?? IDLE : IDLE);
  const snap = useSyncExternalStore(subscribe, read, read);
  useEffect(() => { if (path && !cache.get(path)) load(path); }, [path]);
  const retry = useCallback(() => { if (path) load(path); }, [path]);
  return { status: snap.status, data: snap.data, error: snap.error, stale: snap.stale, fetchedAt: snap.fetchedAt, retry };
}

export const useStorm = (sid: string | null) => useResource<StormResponse>(sid ? endpoints.storm(sid) : null);
/** One scenario of a HYPOTHETICAL storm (risk/simulation.py), e.g. amihan-moderate-sty. */
export const useScenario = (id: string | null) => useResource<SimulationResponse>(id ? endpoints.scenario(id) : null);
/** Past storms (HISTORICAL observations) and the similarity rule, to match a custom storm in the browser. Loaded only when needed. */
/** Advisory guidance per region and the storm action windows (risk/decision.py). */
export const useDecision = () => useResource('/api/decision');
export const useAnalogLibrary = (on: boolean) => useResource<SimulationAnalogsResponse>(on ? endpoints.analogs : null);

/** Several resources as one: loading until all have answered; error if any failed with nothing to show. */
export function combine(...rs: (Resource<unknown> & { retry: () => void })[]) {
  const error = rs.find((r) => r.status === 'error')?.error;
  return {
    status: error ? 'error' as const : rs.every((r) => r.status === 'ready') ? 'ready' as const : 'loading' as const,
    error,
    stale: rs.some((r) => r.stale),
    staleError: rs.find((r) => r.stale)?.error,
    retry: () => rs.forEach((r) => { if (r.status === 'error' || r.stale) r.retry(); }),
  };
}

/**
 * Puts a real backend response in the cache, as if it had just been fetched. Used only by the
 * smoke test (tools/smoke.mjs), which renders pages on the server from live API responses.
 */
export function prime(path: string, data: unknown) {
  cache.set(path, { status: 'ready', stale: false, data, fetchedAt: Date.now() });
  emit();
}
