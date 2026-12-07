/**
 * Landing page: a full-screen 3D map of the 18 regions in their backend priority class, a region
 * card on click, and a cyclone mode that replays any storm from the backend's storm data.
 *
 * Every number on this page comes from the backend API (priority, factors, funding, regions,
 * storms). If the backend does not answer, the page says so and shows no numbers.
 *
 * - Hierarchy from the backend: the map colour is the priority class (its primary output); the
 *   card leads with rank, score and class, then the four factor scores, then funding (context).
 * - Jakob's Law: the map pans, tilts and zooms like every web map (drag, right-drag, wheel), with
 *   +/− and reset at the right edge. Hick's Law: the intro offers one primary action.
 * - Fitts's Law: whole regions are the click target; card and bar controls are ≥ 44 px.
 * - Cyclone mode: one toggle (amber when on, Von Restorff); its controls appear only while it is
 *   on (progressive disclosure), grouped in one bar (Common Region). Turning it on changes nothing
 *   on the map: no storm is preselected, the camera stays put. Only picking a storm frames and plays
 *   it, so the user stays in control of what moves (and the storm starts in that frame: Doherty).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { combine, useResource, useStorm } from '../api/client';
import { CLASS_ORDER, CLASS_STYLE, categoryColor, fmtDate, fmtPhp, fmtScore, stormTitle, useModel, type RegionView } from '../api/model';
import type { StormResponse } from '../api/contract.gen';
import { href } from '../state/router';
import { ClassBadge } from '../components/ui';
import { MapNav } from '../components/MapChrome';
import { StormSearch } from '../components/StormSearch';
import { frameAt } from '../sim/stormLayer';
import type { CesiumMap } from '../sim/CesiumMap';
import { BRAND } from '../brand';
import './landing.css';

/** At 1×, storms play at about this many hours per second; long tracks are sped up to fit MAX_PLAY_SECONDS. */
const HOURS_PER_SEC = 2.4;
const MAX_PLAY_SECONDS = 30;
const STORM_SPEEDS = [1, 2, 4] as const;

type Phase = 'intro' | 'explore';

export default function Landing({ storm: stormRoute }: { storm?: string }) {
  const m = useModel();
  const geo = useResource('/api/regions');
  const index = useResource('/api/storms');
  const state = combine({ ...m, stale: m.stale }, geo);
  const [phase, setPhase] = useState<Phase>(stormRoute != null ? 'explore' : 'intro');
  const [about, setAbout] = useState(false);
  const [contours, setContours] = useState(true);
  const credit = useRef<HTMLDivElement>(null);
  const [mapState, setMapState] = useState<'idle' | 'loading' | 'ready' | 'terrain' | 'flat' | 'nowebgl'>('idle');
  const [sel, setSel] = useState<string | null>(null);
  const byId = useMemo(() => new Map(m.regions.map((r) => [r.psgc, r])), [m.regions]);
  const regionNames = useMemo(() => new Map(m.regions.map((r) => [r.psgc, r.priority.region_short])), [m.regions]);

  /* ---------- cyclone mode ---------- */
  const [stormOn, setStormOn] = useState(stormRoute != null);
  const [sid, setSid] = useState<string | null>(stormRoute || null);
  // a #/storm/<sid> link followed while this page is open (e.g. from a region card) switches the storm
  const [lastRoute, setLastRoute] = useState(stormRoute);
  if (stormRoute !== lastRoute) {
    setLastRoute(stormRoute);
    if (stormRoute != null) { setStormOn(true); setSid(stormRoute || null); setSel(null); setPhase('explore'); }
  }
  const storms = useMemo(() => index.data?.storms ?? [], [index.data]);
  // no storm until the user picks one: opening the simulation does not move or play anything
  const activeSid = stormOn ? sid : null;
  const stormRes = useStorm(activeSid);
  const storm = stormRes.data && stormRes.data.sid === activeSid ? stormRes.data : null;
  const summary = storms.find((s) => s.sid === activeSid) ?? null;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof STORM_SPEEDS)[number]>(1);
  // the bar shrinks to a pill once a storm is picked, so the map stays in view; it expands on demand
  const [barMin, setBarMin] = useState(false);
  const end = storm ? storm.hours[storm.hours.length - 1] : 0;
  const now = storm ? frameAt(storm, t) : null;
  // regions the storm has come within 100 km of so far (backend: regions[].first_within_100km)
  const nowMs = storm && now ? Date.parse(storm.time[0]) + t * 3.6e6 : 0;
  const reached = useMemo(() => (storm ? storm.regions.filter((r) => Date.parse(r.first_within_100km) <= nowMs) : []), [storm, nowMs]);

  /* ---------- the 3D map (created once the backend data is in) ---------- */
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<CesiumMap | null>(null);
  const selectRef = useRef<(psgc: string | null) => void>(() => {});
  const ready = state.status === 'ready';
  useEffect(() => {
    const el = host.current;
    if (!el || !ready || !geo.data) return;
    let alive = true, map: CesiumMap | null = null;
    setMapState('loading');
    import('../sim/CesiumMap').then(({ CesiumMap }) => {
      if (!alive || !host.current) return;
      try { map = new CesiumMap(host.current, geo.data!, m.regions, credit.current ?? undefined); }
      catch (e) { console.warn('[Landing] the 3D map could not start', e); setMapState('nowebgl'); return; }
      mapRef.current = map;
      setMapState('ready');
      map.onTerrain = (st) => setMapState(st);
      map.onSelect = (psgc) => selectRef.current(psgc);
      map.onContextLost = () => setMapState('nowebgl');
    }).catch((e) => { console.warn('[Landing] the 3D map failed to load', e); if (alive) setMapState('nowebgl'); });
    return () => { alive = false; map?.dispose(); mapRef.current = null; el.replaceChildren(); };
    // the map is rebuilt only when the backend's regions or results change
  }, [ready, geo.data, m.regions]);

  const mapReady = mapState === 'ready' || mapState === 'terrain' || mapState === 'flat';
  useEffect(() => { mapRef.current?.setContours(contours); }, [contours, mapState]);

  /* ---------- storm on the map ---------- */
  const hadStorm = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setStorm(storm, index.data?.par_outline ?? []);
    if (storm) { map.frameStorm(storm.bbox); hadStorm.current = true; }
    else if (hadStorm.current) { map.resetView(); hadStorm.current = false; }
  }, [storm, mapReady, index.data]);
  useEffect(() => { mapRef.current?.setStormTime(t); }, [t, storm, mapReady]);
  useEffect(() => { mapRef.current?.setStormHits(reached.map((r) => r.region_psgc)); }, [reached, mapReady]);
  // a newly loaded storm starts at its first frame and plays at once (Doherty)
  useEffect(() => { if (storm) { setT(storm.hours[0]); setPlaying(true); } }, [storm]);
  useEffect(() => {
    if (!playing || !storm) return;
    let raf = 0, last = performance.now();
    const step = (time: number) => {
      const dt = Math.min(0.1, (time - last) / 1000); last = time;
      setT((prev) => {
        const next = prev + dt * Math.max(HOURS_PER_SEC, end / MAX_PLAY_SECONDS) * speed;
        if (next >= end) { setPlaying(false); return end; }
        return next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, end, storm]);

  const toggleStorm = useCallback(() => {
    if (stormOn) { setStormOn(false); setPlaying(false); setSid(null); setBarMin(false); if (window.location.hash.startsWith('#/storm')) window.history.replaceState(null, '', '#/'); return; }
    setStormOn(true); setPhase('explore'); setAbout(false);
  }, [stormOn]);
  const togglePlay = useCallback(() => {
    setPlaying((p) => { if (!p && storm && t >= end) setT(storm.hours[0]); return !p; });
  }, [storm, t, end]);

  /* ---------- click-to-zoom + region card ---------- */
  const cardInset = () => (window.innerWidth > 720 ? { left: 28 + 400 + 24, bottom: 0 } : { left: 0, bottom: Math.round(window.innerHeight * 0.62) + 8 });
  const openRegion = useCallback((psgc: string) => {
    setSel(psgc); setPhase('explore'); setAbout(false);
    const map = mapRef.current;
    if (!map) return;
    map.setLockedRegion(psgc);
    const inset = cardInset();
    map.focusRegion(psgc, inset.left, 1.6, inset.bottom);
  }, []);
  const closeRegion = useCallback((zoomOut = true) => {
    setSel(null);
    const map = mapRef.current;
    if (!map) return;
    map.setLockedRegion(null);
    if (zoomOut) map.restoreView();
  }, []);
  selectRef.current = (psgc) => { if (psgc) openRegion(psgc); else if (sel) closeRegion(false); };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if ((el.tagName === 'CANVAS' && e.key !== 'Escape') || el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
      if (e.key === 'Escape') { if (about) setAbout(false); else if (sel) closeRegion(); else if (stormOn) toggleStorm(); }
      else if (stormOn && e.code === 'Space' && !['BUTTON', 'A'].includes(el.tagName)) { e.preventDefault(); togglePlay(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [about, sel, closeRegion, stormOn, toggleStorm, togglePlay]);

  const selected = sel ? byId.get(sel) ?? null : null;
  const counts = CLASS_ORDER.map((c) => [c, m.regions.filter((r) => r.priority.priority_classification === c).length] as const).filter(([, n]) => n);

  return (
    <div className={`landing${selected ? ' has-card' : ''}${stormOn ? ' has-storm' : ''}`}>
      <div className="landing__map" ref={host} />
      {mapState === 'nowebgl' && <div className="landing__nomap">The 3D map is not available in this browser. Every number is also on the <a href={href({ page: 'priorities' })}>Priorities</a> page.</div>}
      {state.status === 'error' && (
        <div className="landing__nomap" role="alert">
          <strong>No data: the backend API did not answer.</strong><br />{state.error?.message}<br />
          <button type="button" className="landing__quiet" onClick={state.retry}>Try again</button>
        </div>
      )}

      <header className="landing__top">
        <a className="landing__brand" href={href({ page: 'home' })} aria-label={`${BRAND.short} home`}>
          <span className="landing__mark" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}brand/taaap-mark.png`} alt="" width="26" height="26" /></span>
          <span>{BRAND.short}</span>
        </a>
        <nav className="landing__links" aria-label="Landing">
          <button type="button" className="landing__link" onClick={() => setAbout(true)} aria-haspopup="dialog"><span className="lk-long">About the data</span><span className="lk-short">About</span></button>
          <button type="button" className={`landing__link landing__link--storm${stormOn ? ' is-on' : ''}`} aria-pressed={stormOn} onClick={toggleStorm}
            disabled={!mapReady || index.status !== 'ready' || !storms.length} title={index.status === 'error' ? 'Storm data unavailable from the backend' : stormOn ? 'Turn the cyclone mode off (Esc)' : 'Replay a typhoon from the backend storm data'}>
            <CycloneIcon spinning={stormOn && playing} />
            <span className="lk-long">Cyclone simulation</span><span className="lk-short">Cyclone</span>
          </button>
          <a className="landing__link landing__link--solid" href={href({ page: 'priorities' })}><span className="lk-long">Open dashboard →</span><span className="lk-short">Dashboard →</span></a>
        </nav>
      </header>

      {phase === 'intro' && (
        <section className="landing__intro" aria-labelledby="landing-title">
          <img className="landing__logo" src={`${import.meta.env.BASE_URL}brand/taaap-mark.png`} alt="" width="96" height="96" />
          <p className="landing__eyebrow">{BRAND.name}</p>
          <h1 id="landing-title">{BRAND.short}</h1>
          <p className="landing__tagline">{BRAND.tagline}</p>
          <p className="landing__sub">
            {ready && m.methodology
              ? <>{m.regions.length} regions ranked by typhoon hazard, exposure, vulnerability and past damage (model {m.header?.model}, {m.regions[0].priority.assessment_period_start.slice(0, 4)}–{m.regions[0].priority.assessment_period_end.slice(0, 4)}).</>
              : state.status === 'error' ? 'The backend is not answering, so there is nothing to show yet.' : 'Loading the results from the backend…'}
          </p>
          <button type="button" className="landing__play" onClick={() => setPhase('explore')} disabled={!ready} aria-describedby="landing-play-label">
            <span className="landing__pulse" aria-hidden="true" />
            <span className="landing__pulse landing__pulse--2" aria-hidden="true" />
            <svg width="30" height="30" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>
            <span className="sr-only">Explore the map</span>
          </button>
          <p id="landing-play-label" className="landing__playlabel">{ready ? 'Explore the map' : state.status === 'error' ? 'Backend unavailable' : 'Loading data…'}</p>
          <a className="landing__quiet" href={href({ page: 'priorities' })}>or see the ranking</a>
        </section>
      )}

      {/* One key for the map (Common Region): the class colours with their counts, plus a one-line hint
          while nothing is open. Top-left, aligned under the brand: a map is scanned from the top-left,
          so the key is read before the map (F-pattern), and it stays clear of the controls (right),
          the cyclone bar (bottom) and the region card. Ordered High to Unclassified (Serial Position). */}
      {ready && phase === 'explore' && !stormOn && !selected && (
        <section className="map-key" aria-labelledby="map-key-title">
          <h2 id="map-key-title" className="map-key__title">Typhoon priority</h2>
          <ul className="map-key__classes">
            {counts.map(([c, n]) => (
              <li key={c}><i style={{ background: CLASS_STYLE[c].color }} aria-hidden="true" />{CLASS_STYLE[c].short}<b>{n}</b></li>
            ))}
          </ul>
          <p className="map-key__hint">
            {state.stale ? 'Backend not answering · last data shown' : 'Hover the map to see a region · click it for details'}
          </p>
        </section>
      )}

      <div className="landing__cesium-credit" ref={credit} />
      {mapReady && (
        <MapNav dark onZoomIn={() => mapRef.current?.zoomBy(0.7)} onZoomOut={() => mapRef.current?.zoomBy(1.4)} onReset={() => mapRef.current?.resetView()}>
          {mapState === 'terrain' && (
            <button type="button" className={contours ? 'is-on' : undefined} aria-pressed={contours} onClick={() => setContours((v) => !v)}
              aria-label="Elevation contours" title={contours ? 'Hide elevation contours' : 'Show elevation contours'}>
              <svg width="18" height="18" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 11c2-3 4-3 6-1s4 2 6-1M2 7c2-3 4-3 6-1s4 2 6-1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
            </button>
          )}
        </MapNav>
      )}

      <p className="landing__credit">
        Data: backend model {m.header?.model ?? '…'} · OCHA COD-AB · AWS Terrain Tiles
        {mapState === 'loading' || mapState === 'ready' ? ' · loading terrain…' : ''}
        {stormOn && storm ? ' · Storm: NOAA IBTrACS v04r01 via backend' : ''}
      </p>

      {stormOn && (
        <StormBar
          storms={storms} seasons={index.data?.seasons ?? []} regionNames={regionNames} selected={summary} onStorm={(s) => { setSid(s); setBarMin(true); }}
          storm={storm} loading={stormRes.status === 'loading'} error={stormRes.status === 'error' ? stormRes.error?.message ?? 'Storm file unavailable' : null}
          t={t} end={end} onScrub={(v) => { setPlaying(false); setT(v); }} playing={playing} onPlay={togglePlay}
          speed={speed} onSpeed={setSpeed} now={now} reached={reached.length} onClose={toggleStorm}
          minimized={barMin} onMinimize={setBarMin}
        />
      )}

      {selected && <RegionCard key={selected.psgc} r={selected} total={m.regions.filter((x) => x.priority.priority_rank != null).length} storm={storm} t={nowMs} onClose={() => closeRegion()} />}

      {about && (
        <aside className="drawer" role="dialog" aria-modal="false" aria-labelledby="about-title">
          <div className="drawer__head">
            <h2 id="about-title">About the data</h2>
            <button type="button" className="drawer__close" onClick={() => setAbout(false)} aria-label="Close panel" autoFocus>
              <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </button>
          </div>
          <div className="drawer__body">
            {m.methodology ? (
              <>
                <p>{m.methodology.model_name}, model {m.header?.model}, computed {fmtDate(m.header?.at)}.</p>
                <p><code>{m.methodology.formula}</code></p>
                <ul>{Object.entries(m.methodology.factors).map(([k, f]) => <li key={k}><strong>{k} {f.name}</strong> ({f.weight} points)</li>)}</ul>
                <p>Classes: {Object.entries(m.methodology.thresholds).map(([k, v]) => `${k} ≥ ${v}`).join(' · ')}. Scores compare regions with each other; they are not probabilities.</p>
                <p className="drawer__caveat">Every number in this app is read from the backend API. Where the backend has no value, the app shows none.</p>
              </>
            ) : <p>The model's description has not loaded from the backend.</p>}
            <p className="drawer__sources">Sources: regions and results from the backend API (model {m.header?.model ?? '…'}). Boundaries: OCHA COD-AB (PSA/NAMRIA). Elevation: AWS Terrain Tiles (relief ×16, contours every 200 m). Storm tracks: NOAA IBTrACS v04r01 via the backend.</p>
            <a className="drawer__cta" href={href({ page: 'priorities' })}>Open the ranking</a>
            <a className="drawer__secondary" href={href({ page: 'method' })}>Method, checks and limits</a>
          </div>
        </aside>
      )}
    </div>
  );
}

/**
 * Region card (Law of Common Region: one container, chunked groups inside). Progressive disclosure:
 * the backend's three headline values, then its four factor scores, then the latest funding row;
 * the full indicator table is one click away on the profile page.
 */
function RegionCard({ r, total, storm, t, onClose }: { r: RegionView; total: number; storm: StormResponse | null; t: number; onClose: () => void }) {
  const p = r.priority;
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);
  const fund = r.funding.at(-1);
  const near = storm?.regions.find((x) => x.region_psgc === r.psgc) ?? null;
  return (
    <aside className="region-card" role="dialog" aria-modal="false" aria-labelledby="region-card-title">
      <header className="region-card__head">
        <div>
          <p className="region-card__eyebrow">{p.region_short}</p>
          <h2 id="region-card-title">{p.region_name}</h2>
        </div>
        <button ref={closeRef} type="button" className="region-card__close" onClick={onClose} aria-label="Close and zoom out">
          <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </header>

      <section className="region-card__group" aria-label="Priority result">
        <div className="region-stat">
          <span className="region-stat__label">Rank</span>
          <span className="region-stat__value">{p.priority_rank != null ? <>#{p.priority_rank}<small> of {total}</small></> : '—'}</span>
          <span className="region-stat__note">1 = highest</span>
        </div>
        <div className="region-stat">
          <span className="region-stat__label">Score</span>
          <span className="region-stat__value">{fmtScore(p.priority_score)}</span>
          <span className="region-stat__note">{p.priority_score == null ? `range ${fmtScore(p.score_if_missing_factors_lowest)}–${fmtScore(p.score_if_missing_factors_highest)}` : 'of 100'}</span>
        </div>
        <div className="region-stat">
          <span className="region-stat__label">Class</span>
          <span className="region-stat__value" style={{ fontSize: '1rem' }}><ClassBadge value={p.priority_classification} short /></span>
          <span className="region-stat__note">{p.calculation_status}</span>
        </div>
      </section>

      <ul className="region-card__factors" aria-label="Factor scores">
        {r.factors.map((f) => (
          <li key={f.factor_id}>
            <span>{f.factor_name}</span>
            <span className="region-card__bar" aria-hidden="true"><b style={{ width: `${f.factor_score ?? 0}%` }} /></span>
            <strong>{fmtScore(f.factor_score)}</strong>
          </li>
        ))}
      </ul>
      {(p.method_sensitive || p.warnings.length > 0) && (
        <ul className="region-card__context">
          {p.method_sensitive && <li>Rank moves by up to {p.largest_rank_shift} place{p.largest_rank_shift === 1 ? '' : 's'} under other reasonable methods.</li>}
          {p.warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}
      {fund && (
        <p className="region-card__stormnote">LGU disaster funds, FY {fund.fiscal_year}: <strong>{fmtPhp(fund.funding_per_family_php)}</strong> per family{fund.relatively_low_funded ? ' (lowest third of regions)' : ''}. Not part of the score.</p>
      )}

      {storm && (
        <section className="region-card__storm" aria-label="Storm and this region" aria-live="polite">
          <p className="region-card__eyebrow">{stormTitle(storm)} · {storm.season}</p>
          {near ? (
            <div className="region-card__group">
              <div className={`region-stat${Date.parse(near.first_within_100km) <= t ? ' region-stat--alert' : ''}`}>
                <span className="region-stat__label">Closest pass</span>
                <span className="region-stat__value">{near.min_distance_km} km</span>
                <span className="region-stat__note">{near.crossed ? 'centre crossed the region' : 'from the region'}</span>
              </div>
              <div className="region-stat">
                <span className="region-stat__label">Centre wind</span>
                <span className="region-stat__value">{near.max_center_wind_kph ?? '—'}<small> km/h</small></span>
                <span className="region-stat__note">max while within 100 km</span>
              </div>
              <div className="region-stat">
                <span className="region-stat__label">Within 100 km</span>
                <span className="region-stat__value" style={{ fontSize: '0.95rem' }}>{fmtDate(near.first_within_100km)}</span>
                <span className="region-stat__note">{Date.parse(near.first_within_100km) <= t ? 'reached' : 'not yet'}</span>
              </div>
            </div>
          ) : <p className="region-card__stormnote">This storm never came within 100 km of {p.region_short}.</p>}
        </section>
      )}

      <footer className="region-card__actions">
        <button type="button" className="region-card__back" onClick={onClose}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M9 3 5 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          Zoom out
        </button>
        <a className="region-card__link" href={href({ page: 'area', id: r.psgc })}>Full profile →</a>
      </footer>
    </aside>
  );
}

function CycloneIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg className={`cyclone-icon${spinning ? ' is-spinning' : ''}`} width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="2.3" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M9 2.2C5 2.2 2.4 4.9 2.4 8.4M9 15.8c4 0 6.6-2.7 6.6-6.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Cyclone control bar (Law of Common Region: status, playback and legend in one container).
 * Fitts's Law: 44 px play button and a full-width scrubber.
 * Once a storm is picked the bar minimises to a pill (progressive disclosure): the map, which is
 * what the user came to watch, stays in view, while the pill keeps what changes (class, wind,
 * time, progress) and play/pause. A click on the pill brings the full controls back.
 */
function StormBar({ storms, seasons, regionNames, selected, onStorm, storm, loading, error, t, end, onScrub, playing, onPlay, speed, onSpeed, now, reached, onClose, minimized, onMinimize }: {
  storms: Parameters<typeof StormSearch>[0]['storms']; seasons: number[]; regionNames: Map<string, string>; selected: Parameters<typeof StormSearch>[0]['selected'];
  onStorm: (sid: string) => void; storm: StormResponse | null; loading: boolean; error: string | null;
  t: number; end: number; onScrub: (t: number) => void; playing: boolean; onPlay: () => void;
  speed: (typeof STORM_SPEEDS)[number]; onSpeed: (s: (typeof STORM_SPEEDS)[number]) => void;
  now: ReturnType<typeof frameAt> | null; reached: number; onClose: () => void;
  minimized: boolean; onMinimize: (v: boolean) => void;
}) {
  const color = categoryColor(now?.category);
  const start = storm?.hours[0] ?? 0;
  const progress = `${((t - start) / Math.max(1, end - start)) * 100}%`;
  if (minimized && storm && !error) {
    return (
      <section className="storm-mini" aria-label="Cyclone simulation, minimised" style={{ '--cat': color, '--p': progress } as React.CSSProperties}>
        <button type="button" className="storm-play storm-play--sm" onClick={onPlay} aria-label={playing ? 'Pause the storm' : 'Play the storm'}>
          {playing
            ? <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2.5v9M10 2.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
            : <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>}
        </button>
        <button type="button" className="storm-mini__open" onClick={() => onMinimize(false)} aria-expanded="false" aria-label={`Show the cyclone controls (${stormTitle(storm)})`}>
          <span className="storm-mini__cat" aria-live="polite"><i aria-hidden="true" />{now?.category ?? 'No class'}{now?.wind != null && <b>{now.wind} km/h</b>}</span>
          <span className="storm-mini__name">{stormTitle(storm)}</span>
          <span className="storm-mini__time">{now ? fmtDate(now.time).replace(/, \d{4}/, '') : ''}</span>
          <svg className="storm-mini__chev" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 9l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
        <span className="storm-mini__progress" aria-hidden="true" />
      </section>
    );
  }
  return (
    <section className="storm-bar" aria-label="Cyclone simulation controls">
      <div className="storm-bar__row storm-bar__row--head">
        {storm && (
          <span className="storm-chip" style={{ '--cat': color } as React.CSSProperties} aria-live="polite">
            <i aria-hidden="true" />{now?.category ?? 'No class'}<b>{now?.wind != null ? `${now.wind} km/h` : 'no wind data'}</b>
          </span>
        )}
        <StormSearch storms={storms} seasons={seasons} regionNames={regionNames} selected={selected} onSelect={onStorm} />
        {storm && (
          <button type="button" className="storm-bar__close" onClick={() => onMinimize(true)} aria-label="Minimise the cyclone controls" title="Minimise">
            <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        )}
        <button type="button" className="storm-bar__close" onClick={onClose} aria-label="Turn the cyclone simulation off">
          <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      {error ? <p className="storm-bar__note" role="alert">No storm data: {error}</p> : !storm ? <p className="storm-bar__note">{loading ? 'Loading the storm from the backend…' : 'Search for a typhoon to replay its track. The map stays still until you pick one.'}</p> : (
        <>
          <div className="storm-bar__row">
            <button type="button" className="storm-play" onClick={onPlay} aria-label={playing ? 'Pause the storm' : 'Play the storm'}>
              {playing
                ? <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2.5v9M10 2.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                : <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>}
            </button>
            <input className="storm-scrub" type="range" min={start} max={end} step={0.25} value={t} onChange={(e) => onScrub(Number(e.target.value))}
              aria-label="Time along the storm track" aria-valuetext={now ? fmtDate(now.time) : undefined}
              style={{ '--p': `${((t - start) / Math.max(1, end - start)) * 100}%`, '--cat': color } as React.CSSProperties} />
            <span className="storm-bar__time storm-bar__time--wide">{now ? fmtDate(now.time).replace(/, \d{4}/, '') : ''}</span>
            <div className="storm-speed" role="group" aria-label="Playback speed">
              {STORM_SPEEDS.map((v) => <button key={v} type="button" aria-pressed={speed === v} onClick={() => onSpeed(v)}>{v}×</button>)}
            </div>
          </div>
          <ul className="storm-legend">
            <li><i className="lg lg--past" style={{ background: color }} />Track so far</li>
            <li><i className="lg lg--ahead" />Track ahead</li>
            <li><i className="lg lg--wind" style={{ borderColor: color }} />{storm.size_source ? `${storm.outer_threshold_kt}-kt winds (${storm.size_source})` : 'No size data'}</li>
            {storm.size_source && <li><i className="lg lg--ahead" style={{ borderTopColor: color }} />50/64-kt</li>}
            <li><i className="lg lg--hit" /><strong>{reached}</strong>&nbsp;region{reached === 1 ? '' : 's'} within 100 km so far</li>
          </ul>
          <p className="storm-bar__note">
            {now?.pressure != null && <>{now.pressure} hPa · </>}Winds are JTWC 1-minute values × 0.93 on PAGASA's scale; they can differ from PAGASA's official class. Rings show where such winds could occur, not measured winds on land.
            {storm.size_source === 'JMA' && ' JMA sizes use 30-kt winds and are wider by definition than JTWC sizes.'}
          </p>
        </>
      )}
    </section>
  );
}
