/**
 * Typhoon picker for the cyclone mode, over the backend's storm index (/api/storms: every storm that
 * entered the PAR, with the seasons the backend covers).
 *
 * The search box in the cyclone bar opens a centred palette (a modal dialog with its own search
 * field, filters and the list) over a dimmed map:
 * - Centre of the screen: the eye's resting point, equally far from every edge, so the whole list is
 *   in view on any screen (16 px safe margin) and nothing is hidden behind the header or the bar.
 * - Jakob's Law: a command-palette pattern: type to filter, ↑/↓ + Enter to pick, Esc or a click
 *   outside to close; focus returns to the search box.
 * - Hick's Law: four quick filters and three sort orders narrow the list.
 * - Doherty Threshold: typing stays instant because filtering runs on a deferred copy of the query
 *   (useDeferredValue); the list renders 50 rows and adds 50 more as you scroll.
 * - Fitts's Law: 44 px rows, 32 px chips.
 * Filters and sorts use only fields the backend provides (peak_category, crossed_regions,
 * n_regions_within_100km, peak_wind_kph, start).
 * - Two groups, each under its own header (Common Region): Upcoming storms first (the hypothetical,
 *   simulated storm from /api/simulation, always tagged SIMULATED) and Past storms (the archive).
 */
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StormSummary } from '../api/contract.gen';
import { categoryColor, fmtDay, stormTitle } from '../api/model';

type Filter = 'all' | 'upcoming' | 'crossed' | 'super';
type Sort = 'recent' | 'strongest' | 'regions';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'upcoming', label: 'Upcoming (simulated)' },
  { id: 'crossed', label: 'Crossed a region' },
  { id: 'super', label: 'Super typhoons' },
];
const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: 'Most recent' },
  { id: 'strongest', label: 'Strongest' },
  { id: 'regions', label: 'Most regions' },
];
const PAGE = 50;

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** A storm in the Upcoming group: the hypothetical storm from /api/simulation (never a real advisory). */
export interface UpcomingStorm { id: string; title: string; sub: string; category: string | null; search: string }

type Item = { kind: 'up'; u: UpcomingStorm } | { kind: 'past'; s: StormSummary };

export function StormSearch({ storms, seasons, regionNames, selected, onSelect, upcoming = [], selectedUpcoming = null }: {
  storms: StormSummary[]; seasons: number[]; regionNames: Map<string, string>; selected: StormSummary | null; onSelect: (sid: string) => void;
  upcoming?: UpcomingStorm[]; selectedUpcoming?: UpcomingStorm | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const deferred = useDeferredValue(query);
  const [host, setHost] = useState<Element | null>(null); // where the palette is drawn: the landing page

  // search text per storm: names, year, category and the names of the regions it crossed
  const hay = useMemo(() => new Map(storms.map((s) => [s.sid, fold(`${s.local_name ?? ''} ${s.name ?? ''} ${s.season} ${s.peak_category ?? ''} ${s.crossed_regions.map((r) => regionNames.get(r) ?? '').join(' ')}`)])), [storms, regionNames]);
  const results = useMemo(() => {
    const words = fold(deferred).split(/\s+/).filter(Boolean);
    // the backend's storm data is historical (seasons it covers); upcoming storms are simulated and listed apart
    const pool = storms.filter((s) => (filter === 'all' ? true : filter === 'upcoming' ? false : filter === 'crossed' ? s.crossed_regions.length > 0 : s.peak_category === 'STY'))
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
  const ups = useMemo(() => {
    if (filter !== 'all' && filter !== 'upcoming') return [];
    const words = fold(deferred).split(/\s+/).filter(Boolean);
    return upcoming.filter((u) => words.every((w) => fold(`${u.search} upcoming simulated hypothetical`).includes(w)));
  }, [upcoming, filter, deferred]);
  const items: Item[] = useMemo(() => [...ups.map((u) => ({ kind: 'up' as const, u })), ...shown.map((s) => ({ kind: 'past' as const, s }))], [ups, shown]);

  useEffect(() => { setActive(0); setLimit(PAGE); list.current?.scrollTo({ top: 0 }); }, [deferred, filter, sort]);
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active]);
  useEffect(() => { if (open) input.current?.focus({ preventScroll: true }); }, [open]);

  const openWith = (q = '') => { setHost(trigger.current?.closest('.landing') ?? document.body); setQuery(q); setActive(0); setOpen(true); };
  const close = () => { setOpen(false); setQuery(''); trigger.current?.focus({ preventScroll: true }); };
  const choose = (it: Item) => { onSelect(it.kind === 'up' ? it.u.id : it.s.sid); close(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => { const n = Math.min(items.length - 1, i + 1); if (n >= ups.length + limit - 5) setLimit((l) => l + PAGE); return n; });
    } else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && items[active]) { e.preventDefault(); choose(items[active]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (query) setQuery(''); else close(); }
    else if (e.key === 'Tab') { // keep focus inside the dialog
      const items = [...(e.currentTarget.closest('[role="dialog"]')?.querySelectorAll<HTMLElement>('input, button') ?? [])];
      const i = items.indexOf(document.activeElement as HTMLElement);
      const next = items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length];
      if (next) { e.preventDefault(); next.focus(); }
    }
  };
  const onScroll = (e: React.UIEvent<HTMLUListElement>) => {
    const el = e.currentTarget;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 200 && limit < results.length) setLimit((l) => l + PAGE);
  };
  // keep the typing focus in the search field when a chip or row is pressed
  const keep = (e: React.MouseEvent) => e.preventDefault();

  return (
    <div className="storm-search">
      <svg className="storm-search__icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M10.6 10.6 14 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      <button
        ref={trigger} type="button" className="storm-search__input storm-search__trigger" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => openWith()}
        onKeyDown={(e) => { if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); openWith(e.key); } }}
      >
        <span>{selectedUpcoming ? `${selectedUpcoming.title} · upcoming (simulated)` : selected ? `${stormTitle(selected)} · ${selected.season}` : 'Upcoming or past storms: name, year, region…'}</span>
      </button>

      {open && host && createPortal(
        <div className="storm-palette" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div className="storm-search__pop" role="dialog" aria-modal="true" aria-label="Choose a typhoon" onMouseDown={(e) => { if (e.target !== input.current) keep(e); }}>
            <div className="storm-palette__field">
              <svg className="storm-palette__icon" width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M10.6 10.6 14 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
              <input
                ref={input} className="storm-palette__input" type="search" role="combobox"
                aria-label="Search typhoons" aria-expanded="true" aria-controls={`${id}-list`} aria-autocomplete="list"
                aria-activedescendant={items[active] ? `${id}-${active}` : undefined}
                placeholder="Local or international name, year, region…"
                value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKey} autoComplete="off" spellCheck={false}
              />
              <button type="button" className="storm-palette__close" aria-label="Close" onClick={close} onKeyDown={onKey}>
                <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              </button>
            </div>
            <div className="storm-search__tags" role="group" aria-label="Filter storms">
              {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onKeyDown={onKey} onClick={() => setFilter(f.id)}>{f.label}</button>)}
            </div>
            <div className="storm-search__meta">
              <span aria-live="polite">{ups.length ? `${ups.length} upcoming · ` : ''}{results.length.toLocaleString()} past storm{results.length === 1 ? '' : 's'}</span>
              <span className="storm-search__sort" role="group" aria-label="Sort storms">
                {SORTS.map((s) => <button key={s.id} type="button" aria-pressed={sort === s.id} onKeyDown={onKey} onClick={() => setSort(s.id)}>{s.label}</button>)}
              </span>
            </div>
            {filter === 'upcoming' && (
              <p className="storm-search__notice">
                <strong>Simulated only.</strong> The app has no live PAGASA feed, so upcoming storms are hypothetical scenarios that show how it would assess a forecast. They are not advisories.
              </p>
            )}
            <ul id={`${id}-list`} ref={list} role="listbox" aria-label="Storms" className="storm-search__list" onScroll={onScroll}>
              {ups.length > 0 && <li className="storm-search__group" role="presentation">Upcoming storms <em>simulated</em></li>}
              {ups.map((u, i) => (
                <li key={u.id} id={`${id}-${i}`} role="option" aria-selected={i === active} className={`storm-search__upcoming${u.id === selectedUpcoming?.id ? ' is-current' : ''}`}
                  onMouseEnter={() => setActive(i)} onClick={() => choose({ kind: 'up', u })}>
                  <span className="storm-search__cat" style={{ '--cat': categoryColor(u.category) } as React.CSSProperties}>{u.category ?? '—'}</span>
                  <span className="storm-search__title">{u.title} <span className="sim-tag">Simulated</span></span>
                  <span className="storm-search__sub">{u.sub}</span>
                </li>
              ))}
              {shown.length > 0 && <li className="storm-search__group" role="presentation">Past storms <em>{seasons.join('–')}</em></li>}
              {shown.map((s, k) => { const i = ups.length + k; return (
                <li key={s.sid} id={`${id}-${i}`} role="option" aria-selected={i === active} className={s.sid === selected?.sid ? 'is-current' : undefined}
                  onMouseEnter={() => setActive(i)} onClick={() => choose({ kind: 'past', s })}>
                  <span className="storm-search__cat" style={{ '--cat': categoryColor(s.peak_category) } as React.CSSProperties}>{s.peak_category ?? '—'}</span>
                  <span className="storm-search__title">{stormTitle(s)}<small> · {s.season}</small></span>
                  <span className="storm-search__sub">
                    {fmtDay(s.start)} · {s.peak_wind_kph != null ? `${s.peak_wind_kph} km/h peak` : 'no wind data'}
                    {s.crossed_regions.length ? ` · crossed ${s.crossed_regions.map((r) => regionNames.get(r) ?? r).join(', ')}` : s.n_regions_within_100km ? ` · within 100 km of ${s.n_regions_within_100km} region${s.n_regions_within_100km === 1 ? '' : 's'}` : ''}
                  </span>
                </li>
              ); })}
              {limit < results.length && <li className="storm-search__more" role="presentation">Scroll for more ({(results.length - limit).toLocaleString()} left)</li>}
              {!results.length && !ups.length && filter !== 'upcoming' && (
                <li className="storm-search__empty" role="presentation">No storm matches “{query}”{filter !== 'all' ? ' with this filter' : ''}. Try a local name (Yolanda), an international name (Haiyan), a year (2013) or a region (Region VIII).</li>
              )}
            </ul>
            <p className="storm-search__source">Upcoming: hypothetical scenarios, not PAGASA advisories · Past: {storms.length.toLocaleString()} storms that entered the PAR, {seasons.join('–')} (NOAA IBTrACS v04r01 via the backend)</p>
          </div>
        </div>,
        host,
      )}
    </div>
  );
}
