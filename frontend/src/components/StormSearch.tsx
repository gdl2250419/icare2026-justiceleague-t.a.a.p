/**
 * Typhoon search for the cyclone mode (ARIA combobox), over the backend's storm index
 * (/api/storms: every storm that entered the PAR, with the seasons the backend covers).
 *
 * - Jakob's Law: a normal search box: placeholder, results as you type, × to clear, ↑/↓ + Enter, Esc.
 * - Hick's Law: four quick filters and three sort orders narrow the list.
 * - Doherty Threshold: typing stays instant because filtering runs on a deferred copy of the
 *   query (useDeferredValue); the list renders 50 rows and adds 50 more as you scroll.
 * - Fitts's Law: 44 px rows, 32 px chips.
 * - The panel opens upwards and is sized to the space it has: it never runs under the header or off
 *   the screen (16 px safe margin). Filters, sort and source stay visible; only the list scrolls.
 * Filters and sorts use only fields the backend provides (peak_category, crossed_regions,
 * n_regions_within_100km, peak_wind_kph, start).
 */
import { useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { StormSummary } from '../api/contract.gen';
import { categoryColor, fmtDay, stormTitle } from '../api/model';

type Filter = 'all' | 'active' | 'crossed' | 'super';
type Sort = 'recent' | 'strongest' | 'regions';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Incoming / Active' },
  { id: 'crossed', label: 'Crossed a region' },
  { id: 'super', label: 'Super typhoons' },
];
const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: 'Most recent' },
  { id: 'strongest', label: 'Strongest' },
  { id: 'regions', label: 'Most regions' },
];
const PAGE = 50;
const SAFE = 16; // px kept clear at every screen edge and under the header
const GAP = 12;  // px between the search box and the panel

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function StormSearch({ storms, seasons, regionNames, selected, onSelect }: {
  storms: StormSummary[]; seasons: number[]; regionNames: Map<string, string>; selected: StormSummary | null; onSelect: (sid: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const deferred = useDeferredValue(query);
  const wrap = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ left: number; width: number; maxHeight: number } | null>(null);

  // size and place the panel inside the free space above the search box
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const el = wrap.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const header = el.closest('.landing')?.querySelector('.landing__top')?.getBoundingClientRect();
      const top = Math.max(SAFE, (header?.bottom ?? 0) + 8);
      const width = Math.min(500, window.innerWidth - 2 * SAFE);
      const x = Math.min(Math.max(SAFE, box.left - 6), window.innerWidth - SAFE - width);
      setFit({ left: x - box.left, width, maxHeight: Math.min(560, Math.max(160, box.top - GAP - top)) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);

  // search text per storm: names, year, category and the names of the regions it crossed
  const hay = useMemo(() => new Map(storms.map((s) => [s.sid, fold(`${s.local_name ?? ''} ${s.name ?? ''} ${s.season} ${s.peak_category ?? ''} ${s.crossed_regions.map((r) => regionNames.get(r) ?? '').join(' ')}`)])), [storms, regionNames]);
  const results = useMemo(() => {
    const words = fold(deferred).split(/\s+/).filter(Boolean);
    // the backend's storm data is historical (seasons it covers), so it has no active storm
    const pool = storms.filter((s) => (filter === 'all' ? true : filter === 'active' ? false : filter === 'crossed' ? s.crossed_regions.length > 0 : s.peak_category === 'STY'))
      .filter((s) => words.every((w) => hay.get(s.sid)!.includes(w)));
    const by: Record<Sort, (a: StormSummary, b: StormSummary) => number> = {
      recent: (a, b) => b.start.localeCompare(a.start),
      strongest: (a, b) => (b.peak_wind_kph ?? -1) - (a.peak_wind_kph ?? -1) || b.start.localeCompare(a.start),
      regions: (a, b) => b.n_regions_within_100km - a.n_regions_within_100km || b.start.localeCompare(a.start),
    };
    const exact = (s: StormSummary) => (words.length && ([s.local_name, s.name].some((n) => n && fold(n) === words[0]) || String(s.season) === words[0]) ? 0 : 1);
    return pool.sort((a, b) => exact(a) - exact(b) || by[sort](a, b));
  }, [storms, hay, deferred, filter, sort]);
  const shown = results.slice(0, limit);

  useEffect(() => { setActive(0); setLimit(PAGE); list.current?.scrollTo({ top: 0 }); }, [deferred, filter, sort]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const choose = (s: StormSummary) => { onSelect(s.sid); setOpen(false); setQuery(''); input.current?.blur(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault(); setOpen(true);
      setActive((i) => { const n = Math.min(results.length - 1, i + 1); if (n >= limit - 5) setLimit((l) => l + PAGE); return n; });
    } else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && open && shown[active]) { e.preventDefault(); choose(shown[active]); }
    else if (e.key === 'Escape') { e.stopPropagation(); if (query) setQuery(''); else { setOpen(false); input.current?.blur(); } }
  };
  const onScroll = (e: React.UIEvent<HTMLUListElement>) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 200 && limit < results.length) setLimit((l) => l + PAGE);
  };
  const keep = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div ref={wrap} className="storm-search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setQuery(''); } }}>
      <svg className="storm-search__icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M10.6 10.6 14 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      <input
        ref={input} className="storm-search__input" type="search" role="combobox"
        aria-label="Search typhoons" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
        placeholder={open || !selected ? 'Local or international name, year, region…' : `${stormTitle(selected)} · ${selected.season}`}
        value={query}
        onFocus={() => { setOpen(true); setActive(0); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={onKey} autoComplete="off" spellCheck={false}
      />
      {query && (
        <button type="button" className="storm-search__clear" aria-label="Clear search" onMouseDown={keep} onClick={() => { setQuery(''); input.current?.focus(); }}>
          <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      )}
      {open && (
        <div className="storm-search__pop" style={fit ?? undefined}>
          <div className="storm-search__tags" role="group" aria-label="Filter storms">
            {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onMouseDown={keep} onClick={() => setFilter(f.id)}>{f.label}</button>)}
          </div>
          <div className="storm-search__meta">
            <span aria-live="polite">{results.length.toLocaleString()} storm{results.length === 1 ? '' : 's'}</span>
            <span className="storm-search__sort" role="group" aria-label="Sort storms">
              {SORTS.map((s) => <button key={s.id} type="button" aria-pressed={sort === s.id} onMouseDown={keep} onClick={() => setSort(s.id)}>{s.label}</button>)}
            </span>
          </div>
          {filter === 'active' && (
            <p className="storm-search__notice">
              <strong>No active storms.</strong> The backend's storm data covers past seasons only ({seasons.join('–')}); it has no live advisories.
            </p>
          )}
          <ul id={`${id}-list`} ref={list} role="listbox" aria-label="Storms" className="storm-search__list" onScroll={onScroll}>
            {shown.map((s, i) => (
              <li key={s.sid} id={`${id}-${i}`} role="option" aria-selected={i === active} className={s.sid === selected?.sid ? 'is-current' : undefined}
                onMouseDown={keep} onMouseEnter={() => setActive(i)} onClick={() => choose(s)}>
                <span className="storm-search__cat" style={{ '--cat': categoryColor(s.peak_category) } as React.CSSProperties}>{s.peak_category ?? '—'}</span>
                <span className="storm-search__title">{stormTitle(s)}<small> · {s.season}</small></span>
                <span className="storm-search__sub">
                  {fmtDay(s.start)} · {s.peak_wind_kph != null ? `${s.peak_wind_kph} km/h peak` : 'no wind data'}
                  {s.crossed_regions.length ? ` · crossed ${s.crossed_regions.map((r) => regionNames.get(r) ?? r).join(', ')}` : s.n_regions_within_100km ? ` · within 100 km of ${s.n_regions_within_100km} region${s.n_regions_within_100km === 1 ? '' : 's'}` : ''}
                </span>
              </li>
            ))}
            {limit < results.length && <li className="storm-search__more" role="presentation">Scroll for more ({(results.length - limit).toLocaleString()} left)</li>}
            {!results.length && filter !== 'active' && (
              <li className="storm-search__empty" role="presentation">No storm matches “{query}”{filter !== 'all' ? ' with this filter' : ''}. Try a local name (Yolanda), an international name (Haiyan), a year (2013) or a region (Region VIII).</li>
            )}
          </ul>
          <p className="storm-search__source">{storms.length.toLocaleString()} storms that entered the PAR, {seasons.join('–')} · backend storm data (NOAA IBTrACS v04r01)</p>
        </div>
      )}
    </div>
  );
}
