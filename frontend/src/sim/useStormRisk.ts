/**
 * The active simulated storm and its risk for every region: the same calculation the map shows when
 * the storm is played (regionRisk.ts scoreRegionRisk), so the map and every page agree.
 * Amihan and Bagwis come from the backend scenario files (track, regions in reach, matched past
 * storms); a custom storm is rebuilt from the points kept in this browser (customStorm.ts).
 */
import { useMemo } from 'react';
import { ApiError, useAnalogLibrary, useResource, useScenario } from '../api/client';
import type { RegionsResponse } from '../api/contract.gen';
import { useModel, type SimView } from '../api/model';
import { useActiveStorm } from './activeStorm';
import { CUSTOM_ID, buildCustomStorm, loadCustom } from './customStorm';
import { scoreRegionRisk, type RegionRisk } from './regionRisk';

export interface StormRisk {
  status: 'loading' | 'ready' | 'error' | 'none';
  error?: ApiError;
  sid: string;
  /** "Typhoon Amihan", "your custom storm" */
  name: string;
  view: SimView | null;
  /** every region, highest risk first, with a rank */
  ranked: (RegionRisk & { rank: number })[];
  byId: Map<string, RegionRisk & { rank: number }>;
  retry: () => void;
}

export function useStormRisk(): StormRisk {
  const sid = useActiveStorm();
  const isCustom = sid === CUSTOM_ID;
  const idx = useResource('/api/simulation');
  const meta = idx.data?.storms.find((s) => s.id === sid) ?? null;
  const scen = useScenario(meta ? meta.default : null);
  const geo = useResource<RegionsResponse>('/api/regions');
  const m = useModel();
  const lib = useAnalogLibrary(isCustom);
  const custom = useMemo(() => (isCustom ? loadCustom() : null), [isCustom]);

  const view = useMemo<SimView | null>(() => {
    if (isCustom) return custom && geo.data && m.regions.length && lib.data ? buildCustomStorm(custom, geo.data, m.regions, 0, lib.data) : null;
    return scen.data ? { ...scen.data, custom: false } : null;
  }, [isCustom, custom, geo.data, m.regions, lib.data, scen.data]);

  const ranked = useMemo(() => {
    if (!view || !geo.data || !m.regions.length) return [];
    const risk = scoreRegionRisk(view.storm, view.analogs, geo.data, m.regions);
    return [...risk.values()].sort((a, b) => b.score - a.score).map((r, k) => ({ ...r, rank: k + 1 }));
  }, [view, geo.data, m.regions]);
  const byId = useMemo(() => new Map(ranked.map((r) => [r.psgc, r])), [ranked]);

  const name = isCustom ? 'your custom storm' : meta ? `Typhoon ${meta.name}` : 'the simulated storm';
  const failed = [idx, scen, geo, lib].find((r) => r.status === 'error');
  const status: StormRisk['status'] = isCustom && !custom ? 'none'
    : ranked.length ? 'ready' : failed || (idx.status === 'ready' && !meta && !isCustom) ? 'error' : 'loading';
  return {
    status, error: failed?.error ?? (idx.status === 'ready' && !meta && !isCustom ? new ApiError('not_found', `No simulated storm called ${sid}`) : undefined),
    sid, name, view, ranked, byId,
    retry: () => { idx.retry(); scen.retry(); geo.retry(); lib.retry(); m.retry(); },
  };
}
