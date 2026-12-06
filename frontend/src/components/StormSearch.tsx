/**
 * Typhoon search for the Cyclone simulation (ARIA combobox with a typeahead list), over ~1,000
 * storms since 1977 plus the hypothetical scenarios.
 *
 * - Jakob's Law: a normal search box: placeholder, results as you type, × to clear, ↑/↓ + Enter, Esc.
 * - Hick's Law: four quick filters and three sort orders narrow the list; the box never shows a
 *   long static dropdown.
 * - Doherty Threshold: typing stays instant because filtering runs on a deferred copy of the
 *   query (useDeferredValue); the list renders 50 rows and adds 50 more as you scroll, so even
 *   "All" (1,000+ rows) opens in one frame.
 * - Fitts's Law: 44 px rows, 32 px chips and clear button; the list opens upwards, inside the
 *   viewport, because the control bar sits at the bottom of the screen.
 */
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { searchStorms, type StormFilter, type StormOption, type StormSort } from '../data/stormCatalog';

const FILTERS: { id: StormFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'incoming', label: 'Incoming / Active' },
  { id: 'landfall', label: 'Landfall only' },
  { id: 'super', label: 'Super typhoons' },
];
const SORTS: { id: StormSort; label: string }[] = [
  { id: 'recent', label: 'Most recent' },
  { id: 'strongest', label: 'Strongest' },
  { id: 'provinces', label: 'Most provinces' },
];
const PAGE = 50;

export function StormSearch({ options, selected, onSelect, newestRecord, loading }: {
  options: StormOption[]; selected: StormOption; onSelect: (key: string) => void; newestRecord: string | null; loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StormFilter>('all');
  const [sort, setSort] = useState<StormSort>('recent');
  const [active, setActive] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const deferred = useDeferredValue(query);
  const results = useMemo(() => searchStorms(options, deferred, filter, sort), [options, deferred, filter, sort]);
  const shown = results.slice(0, limit);
  const realIncoming = options.filter((o) => o.kind === 'incoming').length;
  const archiveCount = options.filter((o) => o.kind !== 'scenario').length;

  // a new search starts at the top
  useEffect(() => { setActive(0); setLimit(PAGE); list.current?.scrollTo({ top: 0 }); }, [deferred, filter, sort]);
  // keep the keyboard-highlighted row in view
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const choose = (o: StormOption) => {
    onSelect(o.key);
    setOpen(false); setQuery('');
    input.current?.blur();
  };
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
  const keep = (e: React.MouseEvent) => e.preventDefault(); // clicks inside the panel keep focus in the box

  return (
    <div className="storm-search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setQuery(''); } }}>
      <svg className="storm-search__icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M10.6 10.6 14 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      <input
        ref={input}
        className="storm-search__input"
        type="search"
        role="combobox"
        aria-label="Search typhoons"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
        placeholder={open ? 'PAGASA or international name, year, province…' : selected.title + (selected.year ? ` · ${selected.year}` : '')}
        value={query}
        onFocus={() => { setOpen(true); setActive(0); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={onKey}
        autoComplete="off"
        spellCheck={false}
      />
      {!open && <span className="storm-search__current" aria-hidden="true">{selected.kind === 'scenario' ? 'Hypothetical' : selected.kind === 'incoming' ? 'Incoming' : 'Past'}</span>}
      {query && (
        <button type="button" className="storm-search__clear" aria-label="Clear search" onMouseDown={keep} onClick={() => { setQuery(''); input.current?.focus(); }}>
          <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      )}
      {open && (
        <div className="storm-search__pop">
          <div className="storm-search__tags" role="group" aria-label="Filter storms">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" aria-pressed={filter === f.id} onMouseDown={keep} onClick={() => setFilter(f.id)}>{f.label}</button>
            ))}
          </div>
          <div className="storm-search__meta">
            <span aria-live="polite">{loading ? 'Loading the storm archive…' : `${results.length.toLocaleString()} storm${results.length === 1 ? '' : 's'}`}</span>
            <span className="storm-search__sort" role="group" aria-label="Sort storms">
              {SORTS.map((s) => <button key={s.id} type="button" aria-pressed={sort === s.id} onMouseDown={keep} onClick={() => setSort(s.id)}>{s.label}</button>)}
            </span>
          </div>
          {filter === 'incoming' && !realIncoming && (
            <p className="storm-search__notice">
              <strong>No active storms right now</strong> in the bundled archive{newestRecord ? ` (newest record ${newestRecord.slice(0, 10)})` : ''}. The map works offline, so live advisories are not shown. Hypothetical incoming scenarios:
            </p>
          )}
          <ul id={`${id}-list`} ref={list} role="listbox" aria-label="Storms" className="storm-search__list" onScroll={onScroll}>
            {shown.map((o, i) => (
              <li
                key={o.key} id={`${id}-${i}`} role="option" aria-selected={i === active}
                className={o.key === selected.key ? 'is-current' : undefined}
                onMouseDown={keep} onMouseEnter={() => setActive(i)} onClick={() => choose(o)}
              >
                <span className="storm-search__cat" style={{ '--cat': o.cat.color } as React.CSSProperties}>{o.kind === 'scenario' ? 'HYP' : o.cat.short}</span>
                <span className="storm-search__title">{o.title}{o.year ? <small> · {o.year}</small> : null}</span>
                <span className="storm-search__sub">{o.sub}</span>
              </li>
            ))}
            {limit < results.length && <li className="storm-search__more" role="presentation">Scroll for more ({(results.length - limit).toLocaleString()} left)</li>}
            {!results.length && !loading && (
              <li className="storm-search__empty" role="presentation">
                No storm matches “{query}”{filter !== 'all' ? ' with this filter' : ''}. Try a PAGASA name (Odette), an international name (Haiyan), a year (2020) or a province (Samar).
              </li>
            )}
          </ul>
          <p className="storm-search__source">{archiveCount.toLocaleString()} storms that entered the PAR since 1977 · NOAA IBTrACS · PAGASA names where matched</p>
        </div>
      )}
    </div>
  );
}
