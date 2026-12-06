/**
 * Searchable list of every storm the landing map can play:
 * - every tropical cyclone since 1977 whose IBTrACS best track entered the PAR (generated/storms.json,
 *   built by tools/build-storms.mjs; PAGASA local names only where a PAGASA bulletin or the app's
 *   existing mapping gives one), and
 * - the four hypothetical "incoming" scenarios (shifted past tracks, never a forecast).
 *
 * Search matches every word typed against the PAGASA and international names, the year, the month,
 * the category, "landfall", and the provinces and regions inside the storm's damaging-wind swath,
 * ignoring case and accents: "yolanda", "2013", "haiyan leyte", "kristine bicol" and "sty 2020" all work.
 */
import type { ForecastScenario, TrackPoint, AnalogCyclone } from './cyclones';
import type { Province } from './model';
import { REGION_NAMES } from './regions';
import { scenarioTrack, stormCategory } from '../sim/track';

/** Shape of generated/storms.json (see tools/build-storms.mjs). */
export interface StormArchive {
  source: string;
  newestRecord: string;
  built: string;
  firstSeason: number;
  storms: {
    id: string; intl: string | null; local: string | null; localSrc: 'pagasa-bulletin' | 'app' | null; jtwc: string | null;
    year: number; start: string; end: string; t0: string; peakWind: number | null; peakCat: string; minPres: number | null;
    landfall: boolean; provinces: string[]; status: 'past' | 'incoming'; provisional: boolean; windEst: boolean; radiusEst: boolean;
    pts: [number, number, number, number | null, number | null, number][];
  }[];
}

export type StormKind = 'past' | 'incoming' | 'scenario';
export type StormFilter = 'all' | 'incoming' | 'landfall' | 'super';
export type StormSort = 'recent' | 'strongest' | 'provinces';

export interface StormOption {
  key: string;
  kind: StormKind;
  title: string; // 'Odette (Rai)', 'Rai', 'Unnamed depression'
  year: number | null;
  sub: string;
  label: string; // for the region card
  note: string; // honesty note under the controls
  track: TrackPoint[];
  band: 'cone' | 'swath';
  peakWind: number | null;
  cat: ReturnType<typeof stormCategory>;
  landfall: boolean;
  provinceCount: number;
  sortTime: number;
  haystack: string;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function stormCatalog(archive: StormArchive | null, analogs: AnalogCyclone[], scenarios: ForecastScenario[], provinces: Province[]): StormOption[] {
  const byId = new Map(provinces.map((p) => [p.id, p]));
  const out: StormOption[] = [];
  for (const s of archive?.storms ?? []) {
    const m = +s.start.slice(5, 7) - 1;
    const title = s.local && s.intl ? `${s.local} (${s.intl})` : s.intl ?? s.local ?? `Unnamed ${s.peakCat === 'TD' ? 'depression' : 'storm'}`;
    const cat = stormCategory(s.peakWind ?? 0);
    const ps = s.provinces.map((id) => byId.get(id)).filter((p): p is Province => !!p);
    const regions = [...new Set(ps.map((p) => REGION_NAMES[p.region] ?? p.region))];
    const flags = [s.provisional && 'provisional track', s.windEst && 'peak wind converted from US 1-min data', s.radiusEst && 'wind radius partly estimated'].filter(Boolean);
    const t0 = Date.parse(s.t0);
    out.push({
      key: `ib:${s.id}`, kind: s.status, title, year: s.year,
      sub: `${MONTHS[m]} ${s.year} · ${s.peakWind != null ? `${cat.short} ${s.windEst ? '≈' : ''}${s.peakWind} km/h` : 'TD'}${s.landfall ? ' · landfall' : ''}${ps.length ? ` · ${ps.length} province${ps.length === 1 ? '' : 's'}` : ''}`,
      label: `${title} ${s.year}`,
      note: `IBTrACS best track (${s.start} to ${s.end})${s.local ? `; PAGASA name from ${s.localSrc === 'pagasa-bulletin' ? 'its PAGASA bulletin' : 'the app’s storm list'}` : ''}. Shaded band = area its damaging winds swept${flags.length ? `; ${flags.join(', ')}` : ''}.`,
      track: s.pts.map(([t, la, lo, w, pr, r]) => ({ t, lat: la / 10, lon: lo / 10, wind: w ?? 0, pres: pr, r })),
      band: 'swath',
      peakWind: s.peakWind, cat, landfall: s.landfall, provinceCount: ps.length, sortTime: t0,
      haystack: fold(`${s.local ?? ''} ${s.intl ?? ''} ${s.year} ${MONTHS_LONG[m]} ${MONTHS[m]} ${cat.short} ${cat.name} ${s.landfall ? 'landfall' : ''} ${s.status} ${ps.map((p) => p.name).join(' ')} ${regions.join(' ')}`),
    });
  }
  const analogById = new Map(analogs.map((a) => [a.id, a]));
  for (const s of scenarios) {
    const a = analogById.get(s.basedOn);
    const track = scenarioTrack(s, analogs);
    const peak = Math.max(...track.map((p) => p.wind));
    out.push({
      key: `scenario:${s.id}`, kind: 'scenario', title: s.label, year: null,
      sub: `Hypothetical incoming · modelled on ${a ? `${a.localName} (${a.name}) ${a.year}` : 'a past storm'}`,
      label: s.label,
      note: `Hypothetical track shifted from ${a?.name ?? 'a past storm'}; cone and wind radius are illustrative. Not a forecast.`,
      track, band: 'cone', peakWind: peak, cat: stormCategory(peak), landfall: true, provinceCount: 0, sortTime: -Infinity, // listed after real storms
      haystack: fold(`${s.label} ${s.description} hypothetical incoming scenario ${a ? `${a.name} ${a.localName}` : ''}`),
    });
  }
  return out;
}

/**
 * Filter + sort. Every typed word must appear; an exact name or year match ranks first.
 * "incoming" shows real incoming storms (if the bundled data has any) and the hypothetical scenarios.
 */
export function searchStorms(all: StormOption[], query: string, filter: StormFilter, sort: StormSort): StormOption[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  let pool = all.filter((o) =>
    filter === 'all' ? true
      : filter === 'incoming' ? o.kind !== 'past'
        : filter === 'landfall' ? o.kind !== 'scenario' && o.landfall
          : o.kind !== 'scenario' && (o.peakWind ?? 0) >= 185);
  if (words.length) pool = pool.filter((o) => words.every((w) => o.haystack.includes(w)));
  const by: Record<StormSort, (a: StormOption, b: StormOption) => number> = {
    recent: (a, b) => b.sortTime - a.sortTime,
    strongest: (a, b) => (b.peakWind ?? 0) - (a.peakWind ?? 0) || b.sortTime - a.sortTime,
    provinces: (a, b) => b.provinceCount - a.provinceCount || b.sortTime - a.sortTime,
  };
  const exact = (o: StormOption) => (words.length && (fold(o.title).split(/[\s()]+/).includes(words[0]) || String(o.year) === words[0]) ? 0 : 1);
  return pool.sort((a, b) => exact(a) - exact(b) || by[sort](a, b));
}
