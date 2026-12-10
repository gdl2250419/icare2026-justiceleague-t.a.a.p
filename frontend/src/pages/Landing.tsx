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
 * - Upcoming vs past: the storm picker has two groups. Past storms replay as before. The upcoming
 *   storms are HYPOTHETICAL simulations: Typhoon Amihan and Typhoon Bagwis (/api/simulation) and a
 *   custom storm the user plots on the map. Picking one draws its forecast track and cone, opens a
 *   forecast/exposure/risk/past-storms panel, and adds its details to the bar (Amihan and Bagwis
 *   are presets: track, speed and peak intensity are fixed labels, from that storm's backend file;
 *   the custom storm gets points and parameters). Every view is labelled simulated; none is
 *   presented as a PAGASA advisory. Historical, simulated and (future) real forecast data stay apart.
 * - Map layers: trajectory, projected path, intensity, wind rings, wind speed, wind direction,
 *   rainfall and affected regions switch on and off from the bar (the toggles double as the legend).
 *   The timeline marks T0, T+6, T+12, T+24, T+48 and T+72 h.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { combine, useAnalogLibrary, useDecision, useResource, useScenario, useStorm } from '../api/client';
import type { Guide } from '../api/decision';
import { RegionNeeds } from '../components/decision';
import { NEUTRAL_COLOR, RISK_LEVELS, scoreRegionRisk } from '../sim/regionRisk';
import { CATEGORY_COLOR, categoryColor, fmtDate, fmtPhp, fmtScore, stormTitle, useModel, type AnyStorm, type RegionView, type SimView } from '../api/model';
import type { SimulationIndexResponse, SimulationResponse } from '../api/contract.gen';
import { href } from '../state/router';
import { ClassBadge } from '../components/ui';
import { MapNav } from '../components/MapChrome';
import { StormSearch, type UpcomingStorm } from '../components/StormSearch';
import { PastStormRiskPanel, SimPanel, SimTag } from '../components/SimPanel';
import { COMPARE_COLOR, DEFAULT_LAYERS, LEAD_HOURS, frameAt, trendAt, type StormLayers } from '../sim/stormLayer';
import { setActiveStorm } from '../sim/activeStorm';
import { CUSTOM_DEFAULT, CUSTOM_ID, CUSTOM_LIMITS, buildCustomStorm, loadCustom, matchStormHistory, round2, saveCustom, simplifyCourse, type CustomInput } from '../sim/customStorm';

/** How the map takes a custom storm's track: off, a point per click, or a course drawn with the pointer. */
type PlotMode = false | 'click' | 'draw';
import { RAIN_COLORS, WIND_BANDS } from '../sim/fields';
import type { CesiumMap } from '../sim/CesiumMap';
import { BRAND } from '../brand';
import { SheetHandle } from '../components/Sheet';
import { useSheet } from '../components/useSheet';
import './landing.css';

/** At 1×, storms play at about this many hours per second; long tracks are sped up to fit MAX_PLAY_SECONDS. */
const HOURS_PER_SEC = 2.4;
const MAX_PLAY_SECONDS = 30;
const STORM_SPEEDS = [1, 2, 4] as const;

type Phase = 'intro' | 'explore';

/**
 * The simulated advisory (T0) is placed at the latest 6-hourly synoptic time, so the hypothetical
 * storm always reads as upcoming. Only the clock moves: every hour offset, wind and score is the
 * backend's. ISO times in the backend's format (YYYY-MM-DDTHH:MMZ).
 */
const SYNOPTIC_MS = 6 * 3.6e6;
const shiftIso = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString().slice(0, 16) + 'Z';
function anchorScenario(s: SimulationResponse, t0: number): SimulationResponse {
  const ms = t0 - Date.parse(s.issued);
  const sh = (iso: string) => shiftIso(iso, ms);
  return {
    ...s, issued: sh(s.issued),
    summary: { ...s.summary, landfall: s.summary.landfall && { ...s.summary.landfall, time: sh(s.summary.landfall.time) } },
    timeline: s.timeline.map((e) => ({ ...e, time: sh(e.time) })),
    regions: s.regions.map((r) => ({ ...r, first_within_100km: r.first_within_100km && sh(r.first_within_100km) })),
    storm: { ...s.storm, start: sh(s.storm.start), end: sh(s.storm.end), time: s.storm.time.map(sh), regions: s.storm.regions.map((r) => ({ ...r, first_within_100km: sh(r.first_within_100km) })) },
  };
}

export default function Landing({ storm: stormRoute }: { storm?: string }) {
  const m = useModel();
  // advisory guidance (risk/decision.py): the decisions on the intro, what to do in a region, storm action windows
  const guide = useDecision();
  const geo = useResource('/api/regions');
  const index = useResource('/api/storms');
  const state = combine({ ...m, stale: m.stale }, geo);
  const [phase, setPhase] = useState<Phase>(stormRoute != null ? 'explore' : 'intro');
  const [openDecision, setOpenDecision] = useState<string | null>(null); // phones: which decision header is open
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
  const [simPanel, setSimPanel] = useState(true);
  const [compareSid, setCompareSid] = useState<string | null>(null);
  const [plotting, setPlotting] = useState<PlotMode>(false);
  // the bar shrinks to a pill once a storm is picked, so the map stays in view; it expands on demand
  const [barMin, setBarMin] = useState(false);
  // a #/storm/<sid> link followed while this page is open (e.g. from a region card) switches the storm
  const [lastRoute, setLastRoute] = useState(stormRoute);
  if (stormRoute !== lastRoute) {
    setLastRoute(stormRoute);
    if (stormRoute != null) { setStormOn(true); setSid(stormRoute || null); setSel(null); setPhase('explore'); setSimPanel(true); setCompareSid(null); setPlotting(false); if (stormRoute === CUSTOM_ID) setBarMin(false); }
  }
  const storms = useMemo(() => index.data?.storms ?? [], [index.data]);
  // no storm until the user picks one: opening the simulation does not move or play anything
  const activeSid = stormOn ? sid : null;

  /* ---------- hypothetical storms: Amihan and Bagwis (backend /api/simulation) and a custom storm ---------- */
  const simIndex = useResource('/api/simulation');
  const simMeta = simIndex.data?.storms.find((x) => x.id === activeSid) ?? null;
  const isCustom = activeSid === CUSTOM_ID;
  // simulated ids (SIM-…) never go to the historical endpoint, even before the simulation index has loaded
  const isSim = simMeta != null || isCustom || (activeSid?.startsWith('SIM-') ?? false);
  // Amihan and Bagwis are preset storms: each always shows its own scenario (speed and intensity are part of the storm)
  const scenarioId = simMeta ? simMeta.default : null;
  const scenRes = useScenario(scenarioId);
  // the last scenario stays on screen while the next loads, so the map and score never blink
  const [shownScen, setShownScen] = useState<SimulationResponse | null>(null);
  if (scenRes.data && scenRes.data.id === scenarioId && scenRes.data !== shownScen) setShownScen(scenRes.data);
  const [t0] = useState(() => Math.floor(Date.now() / SYNOPTIC_MS) * SYNOPTIC_MS);
  const simKey = simMeta?.key ?? null;
  const scen = useMemo(() => (simKey && shownScen && shownScen.controls.storm === simKey ? anchorScenario(shownScen, t0) : null), [simKey, shownScen, t0]);
  // the custom storm: built in the browser from the plotted points (same rules as the backend's)
  // the last plotted storm comes back after leaving the map, and the action plan can rank regions by it
  const [custom, setCustom] = useState<CustomInput>(() => loadCustom() ?? CUSTOM_DEFAULT);
  useEffect(() => { if (isCustom) saveCustom(custom); }, [isCustom, custom]);
  // the simulated storm picked here is the one every page plans for
  useEffect(() => { if (activeSid && isSim) setActiveStorm(activeSid); }, [activeSid, isSim]);
  // the past-storm library: for a custom storm, and for a replayed past storm (both matched in the browser)
  const analogLib = useAnalogLibrary(isCustom || (stormOn && !!activeSid && !isSim));
  const customView = useMemo(() => (isCustom && geo.data && m.regions.length ? buildCustomStorm(custom, geo.data, m.regions, t0, analogLib.data ?? null) : null), [isCustom, custom, geo.data, m.regions, t0, analogLib.data]);
  const view = useMemo<SimView | null>(() => (isCustom ? customView : scen ? { ...scen, custom: false } : null), [isCustom, customView, scen]);
  const compareRes = useStorm(compareSid);
  const compare = compareRes.data && compareRes.data.sid === compareSid ? compareRes.data : null;
  const upcoming = useMemo<UpcomingStorm[]>(() => {
    const d = simIndex.data;
    const out: UpcomingStorm[] = (d?.storms ?? []).map((x) => {
      const sc = d!.scenarios.find((r) => r.id === x.default);
      return { id: x.id, title: `Typhoon ${x.name}`, category: sc?.peak_category ?? null,
        sub: `Hypothetical · towards ${x.focus} · risk ${sc?.risk_score.toFixed(0)} (${sc?.risk_level})`,
        search: `${x.name} ${x.id} ${x.focus} ${x.description}` };
    });
    if (geo.data) out.push({ id: CUSTOM_ID, title: 'Custom storm', category: null, sub: 'Hypothetical · plot your own track on the map, set its strength and speed', search: 'custom plot own draw track waypoints' });
    return out;
  }, [simIndex.data, geo.data]);
  const [layers, setLayers] = useState<StormLayers>(DEFAULT_LAYERS);

  const stormRes = useStorm(isSim ? null : activeSid);
  const past = stormRes.data && stormRes.data.sid === activeSid ? stormRes.data : null;
  const storm: AnyStorm | null = isSim ? view?.storm ?? null : past;
  const stormKey = storm ? (isSim ? activeSid : storm.sid) : null;
  const summary = storms.find((s) => s.sid === activeSid) ?? null;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof STORM_SPEEDS)[number]>(1);
  const end = storm ? storm.hours[storm.hours.length - 1] : 0;
  const now = storm ? frameAt(storm, t) : null;
  // regions the storm has come within 100 km of so far (backend: regions[].first_within_100km)
  const nowMs = storm && now ? Date.parse(storm.time[0]) + t * 3.6e6 : 0;
  const reached = useMemo(() => (storm ? storm.regions.filter((r) => Date.parse(r.first_within_100km) <= nowMs) : []), [storm, nowMs]);
  // T0, T+6 … T+72 on the timeline: from the advisory for a simulated storm, from the first track point for a past one
  const marks = useMemo(() => (storm ? LEAD_HOURS.map((h) => ({ t: storm.hours[0] + (view?.t0_hour ?? 0) + h, label: h === 0 ? 'T0' : `T+${h}` })).filter((x) => x.t <= end + 1e-6) : []), [storm, view, end]);

  /* ---------- the 3D map (created once the backend data is in) ---------- */
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<CesiumMap | null>(null);
  const selectRef = useRef<(psgc: string | null) => void>(() => {});
  const pickRef = useRef<(lon: number, lat: number) => void>(() => {});
  pickRef.current = (lon, lat) => {
    const [x0, x1] = CUSTOM_LIMITS.lon, [y0, y1] = CUSTOM_LIMITS.lat;
    if (lon < x0 || lon > x1 || lat < y0 || lat > y1) return;
    setCustom((c) => (c.points.length >= CUSTOM_LIMITS.points ? c : { ...c, points: [...c.points, [round2(lon), round2(lat)]] }));
  };
  // a plotted point dragged on the map; a point dropped outside the allowed area goes to its edge
  const moveRef = useRef<(i: number, lon: number, lat: number) => void>(() => {});
  moveRef.current = (i, lon, lat) => {
    const [x0, x1] = CUSTOM_LIMITS.lon, [y0, y1] = CUSTOM_LIMITS.lat;
    setCustom((c) => ({ ...c, points: c.points.map((p, k) => (k === i ? [round2(Math.max(x0, Math.min(x1, lon))), round2(Math.max(y0, Math.min(y1, lat)))] : p)) }));
  };
  // a course drawn on the map replaces the track, then the storm is built and shown
  const strokeRef = useRef<(path: [number, number][]) => void>(() => {});
  strokeRef.current = (path) => {
    const pts = simplifyCourse(path);
    if (pts.length < 2) return;
    setCustom((c) => ({ ...c, points: pts }));
    setPlotting(false);
  };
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
      map.onPick = (lon, lat) => pickRef.current(lon, lat);
      map.onMovePoint = (i, lon, lat) => moveRef.current(i, lon, lat);
      map.onStroke = (path) => strokeRef.current(path);
    }).catch((e) => { console.warn('[Landing] the 3D map failed to load', e); if (alive) setMapState('nowebgl'); });
    return () => { alive = false; map?.dispose(); mapRef.current = null; el.replaceChildren(); };
    // the map is rebuilt only when the backend's regions or results change
  }, [ready, geo.data, m.regions]);

  const mapReady = mapState === 'ready' || mapState === 'terrain' || mapState === 'flat';
  useEffect(() => { mapRef.current?.setContours(contours); }, [contours, mapState]);

  /* ---------- storm on the map ---------- */
  const framed = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setStorm(storm, index.data?.par_outline ?? simIndex.data?.par_outline ?? [], view?.rain ?? null, view ? view.t0_hour : null);
    // the camera moves only when a different storm is picked, not when a scenario control changes,
    // and never while custom-storm points are being plotted (it would move the next click's target)
    if (isCustom && plotting) { if (storm) framed.current = stormKey; }
    else if (storm && stormKey !== framed.current) { const bbox = storm.bbox; requestAnimationFrame(() => map.frameStorm(bbox, 1.6, mapInsets())); framed.current = stormKey; }
    else if (!storm && framed.current) { map.resetView(); framed.current = null; }
    // view changes with storm (same memo), and plotting only matters when the storm changes, so neither is listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storm, stormKey, mapReady, index.data, simIndex.data]);
  // a hypothetical storm's forecast cone, plus one past track to compare with (after setStorm, which clears them)
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.setStormOverlay(view?.cone ?? null, compare ? { lon: compare.lon, lat: compare.lat, label: `${stormTitle(compare)} ${compare.season}` } : null);
  }, [view, compare, storm, mapReady]);
  useEffect(() => { mapRef.current?.setStormTime(t); }, [t, storm, mapReady]);
  useEffect(() => { mapRef.current?.setStormLayers(layers); }, [layers, mapReady]);
  useEffect(() => { mapRef.current?.setStormHits(layers.regions ? reached.map((r) => r.region_psgc) : []); }, [reached, layers.regions, mapReady]);
  // plotting a custom storm: clicks add points or a drag draws the course; the points stay drawn
  // (and can be dragged) while it is picked
  useEffect(() => { mapRef.current?.setPickMode(isCustom ? plotting : false, isCustom); }, [isCustom, plotting, mapReady]);
  useEffect(() => { mapRef.current?.setStormDraft(isCustom ? custom.points : []); }, [isCustom, custom.points, mapReady]);
  // a newly picked storm (simulated or past) waits at its first frame for the user to press play:
  // that is when its risk is calculated
  useEffect(() => { if (stormKey) { setT(0); setPlaying(false); } }, [stormKey]);

  /* ---------- storm risk per region: neutral until a simulated storm is played ---------- */
  const [riskOn, setRiskOn] = useState(false);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  // pressing play calculates the storm's risk; it stays on screen when paused or finished
  useEffect(() => { if (playing && storm) setRiskOn(true); }, [playing, storm]);
  // a different or edited storm goes back to neutral until it is played (an update while it plays is scored at once)
  useEffect(() => { if (!playingRef.current) setRiskOn(false); }, [view, past]);
  // past storms like the one on the map: the backend's for Amihan and Bagwis, matched in the browser for a custom or replayed storm
  const pastAnalogs = useMemo(() => (past && geo.data && analogLib.data ? matchStormHistory(past, geo.data, analogLib.data) : null), [past, geo.data, analogLib.data]);
  const riskAnalogs = isSim ? view?.analogs ?? [] : pastAnalogs ?? [];
  const regionRisk = useMemo(() => (riskOn && storm && geo.data && m.regions.length ? scoreRegionRisk(storm, riskAnalogs, geo.data, m.regions) : null),
    // riskAnalogs follows view and pastAnalogs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [riskOn, storm, view, pastAnalogs, geo.data, m.regions]);
  const pastNote = analogLib.status === 'error' ? `Past storms unavailable: ${analogLib.error?.message ?? 'the backend did not answer'}. Restart the API server (npm run dev) if it predates the simulation files.`
    : analogLib.status !== 'ready' ? 'Loading past storms from the backend…' : null;
  useEffect(() => { mapRef.current?.setRisk(regionRisk); }, [regionRisk, mapReady]);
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
    if (stormOn) { setStormOn(false); setPlaying(false); setSid(null); setBarMin(false); setCompareSid(null); setPlotting(false); if (window.location.hash.startsWith('#/storm')) window.history.replaceState(null, '', '#/'); return; }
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
      if (e.key === 'Escape') { if (plotting) setPlotting(false); else if (about) setAbout(false); else if (sel) closeRegion(); else if (stormOn) toggleStorm(); }
      else if (stormOn && e.code === 'Space' && !['BUTTON', 'A'].includes(el.tagName)) { e.preventDefault(); togglePlay(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [about, sel, closeRegion, stormOn, toggleStorm, togglePlay, plotting]);

  const selected = sel ? byId.get(sel) ?? null : null;
  const pickStorm = useCallback((s: string) => {
    setSid(s); setCompareSid(null); setPlotting(false);
    setBarMin(s !== CUSTOM_ID); // the custom storm keeps its controls open: they are how it is made
    setSimPanel(true); // the forecast panel for a simulated storm, the risk panel for a past one
  }, []);
  const showSim = isSim && view && simPanel && !selected;
  const showPastRisk = !isSim && !!past && simPanel && !selected;
  const riskCounts = regionRisk ? RISK_LEVELS.map((l) => [l, [...regionRisk.values()].filter((r) => r.level === l.level).length] as const) : [];

  return (
    <div className={`landing${selected ? ' has-card' : ''}${stormOn ? ' has-storm' : ''}${showSim || showPastRisk ? ' has-sim' : ''}`}>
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
          <a className="landing__link landing__link--solid" href={href({ page: 'plan' })}><span className="lk-long">Action plan →</span><span className="lk-short">Plan →</span></a>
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
              ? <>Typhoon decision support for the Philippines' {m.regions.length} regions.</>
              : state.status === 'error' ? 'The backend is not answering, so there is nothing to show yet.' : 'Loading the results from the backend…'}
          </p>
          {/* The three decisions the tool supports, as the first choice (Hick's Law: three options, each
              phrased as the question its user is asking). The questions come from the backend's guidance. */}
          {guide.data && (
            <nav className="landing__decide" aria-label="What do you need to decide?">
              <div className="landing__decide-row">
                {guide.data.decisions.map((d) => {
                  const tag = d.id === 'prepare' ? 'Storm forecast' : d.id === 'respond' ? 'Storm approaching' : 'Budget season';
                  const open = openDecision === d.id;
                  return (
                    // phones: an accordion, only the headers show and a tap opens one (the toggle is
                    // hidden on larger screens, where the wrapper is display: contents and the link is the card)
                    <div key={d.id} className={`landing__decision-wrap${open ? ' is-open' : ''}`}>
                      <button type="button" className="landing__decision-toggle" aria-expanded={open} aria-controls={`decision-${d.id}`}
                        onClick={() => setOpenDecision(open ? null : d.id)}>
                        <span>{tag}</span>
                        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                      </button>
                      <a id={`decision-${d.id}`} className="landing__decision" href={d.id === 'respond' ? href({ page: 'home', storm: '' }) : href({ page: d.id === 'prepare' ? 'plan' : 'funding' })}>
                        <span className="landing__decision-tag">{tag}</span>
                        <strong>{d.question}</strong>
                        <span className="sr-only">{d.use}</span>
                        <span className="landing__decision-go" aria-hidden="true">Open →</span>
                      </a>
                    </div>
                  );
                })}
              </div>
            </nav>
          )}
          <button type="button" className="landing__play" onClick={() => setPhase('explore')} disabled={!ready} aria-describedby="landing-play-label">
            <span className="landing__pulse" aria-hidden="true" />
            <span className="landing__pulse landing__pulse--2" aria-hidden="true" />
            <svg width="30" height="30" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>
            <span className="sr-only">Explore the map</span>
          </button>
          <p id="landing-play-label" className="landing__playlabel">{ready ? 'Explore the map' : state.status === 'error' ? 'Backend unavailable' : 'Loading data…'}</p>
        </section>
      )}

      {/* One key for the map (Common Region): the class colours with their counts, plus a one-line hint
          while nothing is open. Top-left, aligned under the brand: a map is scanned from the top-left,
          so the key is read before the map (F-pattern), and it stays clear of the controls (right),
          the cyclone bar (bottom) and the region card. Ordered High to Unclassified (Serial Position). */}
      {ready && phase === 'explore' && !selected && !showSim && (
        <section className="map-key" aria-labelledby="map-key-title">
          <h2 id="map-key-title" className="map-key__title">Storm risk</h2>
          <ul className="map-key__classes">
            {regionRisk
              ? riskCounts.map(([l, n]) => <li key={l.level}><i style={{ background: l.color }} aria-hidden="true" />{l.level}<b>{n}</b></li>)
              : <li><i style={{ background: NEUTRAL_COLOR }} aria-hidden="true" />No storm simulated<b>{m.regions.length}</b></li>}
          </ul>
          <p className="map-key__hint">
            {state.stale ? 'Backend not answering · last data shown'
              : regionRisk ? 'Simulated: this storm compared with past storms on path, intensity, size and speed'
              : isSim ? 'Press play to calculate each region’s risk from this storm'
              : 'Open the cyclone simulation, pick or plot a storm and press play'}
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
        {stormOn && storm ? (isSim ? ' · Storm: HYPOTHETICAL simulation (simulated rainfall), not a PAGASA advisory' : ' · Storm: NOAA IBTrACS v04r01 via backend') : ''}
      </p>

      {stormOn && (
        <StormBar
          storms={storms} seasons={index.data?.seasons ?? []} regionNames={regionNames} selected={summary} onStorm={pickStorm}
          upcoming={upcoming} selectedUpcoming={isSim ? upcoming.find((u) => u.id === activeSid) ?? null : null}
          storm={storm} loading={isCustom ? false : isSim ? (simIndex.status === 'loading' || scenRes.status === 'loading') && !scen : stormRes.status === 'loading'}
          error={isCustom ? null : isSim ? (scenRes.status === 'error' ? scenRes.error?.message ?? 'Scenario file unavailable' : simIndex.status === 'error' ? simIndex.error?.message ?? 'Simulation index unavailable' : simIndex.status === 'ready' && !simMeta ? 'No such simulated storm' : null) : stormRes.status === 'error' ? stormRes.error?.message ?? 'Storm file unavailable' : null}
          layers={layers} onLayer={(k) => setLayers((l) => ({ ...l, [k]: !l[k] }))} marks={marks} compact={isCustom && !!plotting} hasRain={!!view} isSim={isSim}
          t={t} end={end} onScrub={(v) => { setPlaying(false); setT(v); }} playing={playing} onPlay={togglePlay}
          speed={speed} onSpeed={setSpeed} now={now} reached={reached.length} onClose={toggleStorm}
          minimized={barMin} onMinimize={setBarMin} riskPanel={!isSim && past && !simPanel ? () => setSimPanel(true) : null}
          sim={simMeta && simIndex.data ? { index: simIndex.data, meta: simMeta, scen, busy: scenRes.status === 'loading', compare: compare ? `${stormTitle(compare)} ${compare.season}` : null, panel: simPanel, onPanel: () => setSimPanel(true) } : null}
          custom={isCustom ? <CustomControls input={custom} onChange={setCustom} plotting={plotting} onPlotting={setPlotting} view={customView} panel={simPanel} onPanel={() => setSimPanel(true)} /> : null}
        />
      )}

      {showSim && (
        <SimPanel
          index={simIndex.data ?? null} view={view!} regionNames={regionNames} geo={geo.data} loading={!isCustom && scenRes.status === 'loading'}
          pastNote={isCustom ? pastNote : null}
          nowHour={t - view!.t0_hour} nowWind={now?.wind ?? null} nowCategory={now?.category ?? null}
          onScrub={(h) => { setPlaying(false); setT(Math.min(end, Math.max(0, h + view!.t0_hour))); }}
          onRegion={openRegion} compareSid={compareSid} onCompare={setCompareSid}
          onReplay={(s) => pickStorm(s)} onClose={() => setSimPanel(false)}
          guide={guide.data ?? null} regionRisk={regionRisk} onPlay={togglePlay}
        />
      )}
      {showPastRisk && (
        <PastStormRiskPanel storm={past!} risk={regionRisk} analogs={pastAnalogs ?? []} pastNote={pastNote} regionNames={regionNames}
          onRegion={openRegion} onPlay={togglePlay} compareSid={compareSid} onCompare={setCompareSid} onReplay={(s) => pickStorm(s)} onClose={() => setSimPanel(false)} />
      )}

      {selected && <RegionCard key={selected.psgc} r={selected} total={m.regions.filter((x) => x.priority.priority_rank != null).length} storm={storm} t={nowMs} onClose={() => closeRegion()} guide={guide.data ?? null} />}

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
 * the backend's three headline values, then what to do here (tier, confidence and the first two
 * actions from the decision guidance), then its four factor scores, then the latest funding row;
 * the full indicator table is one click away on the profile page.
 */
function RegionCard({ r, total, storm, t, onClose, guide }: { r: RegionView; total: number; storm: AnyStorm | null; t: number; onClose: () => void; guide: Guide | null }) {
  const p = r.priority;
  const need = guide?.regions.find((x) => x.region_psgc === r.psgc);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);
  const fund = r.funding.at(-1);
  const near = storm?.regions.find((x) => x.region_psgc === r.psgc) ?? null;
  const sheet = useSheet('peek');
  return (
    <aside className={`region-card ${sheet.className}`} role="dialog" aria-modal="false" aria-labelledby="region-card-title">
      <SheetHandle state={sheet.state} setState={sheet.setState} label="the region card" hint="Pull up for what to do here and more" />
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

      {need && guide && (
        <section className="region-card__needs" aria-label="What to do here">
          <p className="region-card__eyebrow">What to do here</p>
          <RegionNeeds r={need} guide={guide} limit={2} compact />
        </section>
      )}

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
          <p className="region-card__eyebrow">{storm.size_source === 'SIM' ? <>{storm.name} · simulated forecast <SimTag /></> : <>{stormTitle(storm)} · {storm.season}</>}</p>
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
type SimMeta = SimulationIndexResponse['storms'][number];
interface SimBar {
  index: SimulationIndexResponse; meta: SimMeta; scen: SimulationResponse | null; busy: boolean;
  compare: string | null; panel: boolean; onPanel: () => void;
}

function StormBar({ riskPanel, storms, seasons, regionNames, selected, onStorm, upcoming, selectedUpcoming, storm, loading, error, t, end, onScrub, playing, onPlay, speed, onSpeed, now, reached, onClose, minimized, onMinimize, sim, custom, layers, onLayer, marks, hasRain, isSim, compact }: {
  storms: Parameters<typeof StormSearch>[0]['storms']; seasons: number[]; regionNames: Map<string, string>; selected: Parameters<typeof StormSearch>[0]['selected'];
  upcoming: UpcomingStorm[]; selectedUpcoming: UpcomingStorm | null;
  onStorm: (sid: string) => void; storm: AnyStorm | null; loading: boolean; error: string | null; sim: SimBar | null; custom: React.ReactNode;
  t: number; end: number; onScrub: (t: number) => void; playing: boolean; onPlay: () => void;
  /** a past storm with its region risk panel closed: reopens it */
  riskPanel: (() => void) | null;
  speed: (typeof STORM_SPEEDS)[number]; onSpeed: (s: (typeof STORM_SPEEDS)[number]) => void;
  now: ReturnType<typeof frameAt> | null; reached: number; onClose: () => void;
  minimized: boolean; onMinimize: (v: boolean) => void;
  layers: StormLayers; onLayer: (k: keyof StormLayers) => void; marks: { t: number; label: string }[]; hasRain: boolean; isSim: boolean;
  /** plotting a custom storm: only the plotting controls, so the map stays clickable */
  compact: boolean;
}) {
  const color = categoryColor(now?.category);
  const start = storm?.hours[0] ?? 0;
  const pct = (v: number) => `${((v - start) / Math.max(1, end - start)) * 100}%`;
  const progress = pct(t);
  const trend = storm && now ? trendAt(storm, now.i) : null;
  const [layersOpen, setLayersOpen] = useState(() => typeof window !== 'undefined' && window.innerHeight >= 980);
  // the scrubber's width in px, so lead-time labels are thinned by real spacing, not by share of the track
  const [scrubW, setScrubW] = useState(300);
  const scrubObs = useRef<ResizeObserver | null>(null);
  const scrubRef = useCallback((el: HTMLDivElement | null) => {
    scrubObs.current?.disconnect();
    if (!el) return;
    scrubObs.current = new ResizeObserver(([e]) => setScrubW(e.contentRect.width));
    scrubObs.current.observe(el);
  }, []);
  // a label needs ~40 px from the previous label; closer marks become ticks (≥ 12 px apart), closer still are left out
  const shownMarks = useMemo(() => {
    let lastLabel = -Infinity, lastAny = -Infinity;
    const out: { t: number; label: string; tick: boolean }[] = [];
    for (const m of marks) {
      const x = ((m.t - start) / Math.max(1, end - start)) * scrubW;
      if (x - lastLabel >= 40) { out.push({ ...m, tick: false }); lastLabel = lastAny = x; }
      else if (x - lastAny >= 12) { out.push({ ...m, tick: true }); lastAny = x; }
    }
    return out;
  }, [marks, start, end, scrubW]);
  const trendText = trend == null ? '' : trend >= 5 ? '▲' : trend <= -5 ? '▼' : '';
  const trendLabel = trend == null ? '' : trend >= 5 ? 'strengthening' : trend <= -5 ? 'weakening' : 'steady';
  if (minimized && storm && !error) {
    return (
      <section className="storm-mini" aria-label="Cyclone simulation, minimised" style={{ '--cat': color, '--p': progress } as React.CSSProperties}>
        <button type="button" className="storm-play storm-play--sm" onClick={onPlay} aria-label={playing ? 'Pause the storm' : 'Play the storm'}>
          {playing
            ? <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2.5v9M10 2.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
            : <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>}
        </button>
        <button type="button" className="storm-mini__open" onClick={() => onMinimize(false)} aria-expanded="false" aria-label={`Show the cyclone controls (${stormTitle(storm)})`}>
          <span className="storm-mini__cat" aria-live="polite"><i aria-hidden="true" />{now?.category ?? 'No class'}{trendText && <em aria-label={trendLabel}>{trendText}</em>}{now?.wind != null && <b>{now.wind} km/h</b>}</span>
          <span className="storm-mini__name">{isSim ? <>{storm.name} <span className="sim-tag">Simulated</span></> : stormTitle(storm)}</span>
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
            <i aria-hidden="true" />{now?.category ?? 'No class'}{trendText && <em title={`Intensity over the next 6 h: ${trendLabel}`} aria-label={trendLabel}>{trendText}</em>}<b>{now?.wind != null ? `${now.wind} km/h` : 'no wind data'}</b>
          </span>
        )}
        <StormSearch storms={storms} seasons={seasons} regionNames={regionNames} selected={selected} onSelect={onStorm} upcoming={upcoming} selectedUpcoming={selectedUpcoming} />
        {storm && (
          <button type="button" className="storm-bar__close" onClick={() => onMinimize(true)} aria-label="Minimise the cyclone controls" title="Minimise">
            <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        )}
        <button type="button" className="storm-bar__close" onClick={onClose} aria-label="Turn the cyclone simulation off">
          <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      {sim && <SimControls sim={sim} />}
      {custom}
      {error ? <p className="storm-bar__note" role="alert">No storm data: {error}</p> : !storm || compact ? (
        custom ? null : (
          <>
            {upcoming.length > 0 && !loading && (
              <div className="storm-quick" role="group" aria-label="Quick picks">
                <span className="storm-quick__label">Upcoming</span>
                {upcoming.map((u) => (
                  <button key={u.id} type="button" className="storm-quick__pill" onClick={() => onStorm(u.id)}>
                    <i style={{ background: u.category ? categoryColor(u.category) : 'transparent', borderStyle: u.category ? 'none' : 'dashed' }} aria-hidden="true" />{u.title}<span className="sim-tag">Simulated</span>
                  </button>
                ))}
              </div>
            )}
            <p className="storm-bar__note">{loading ? 'Loading the storm from the backend…' : 'Pick an upcoming (simulated) storm above, plot your own, or search past typhoons to replay a track. The map stays still until you pick one.'}</p>
          </>
        )
      ) : (
        <>
          <div className="storm-bar__row">
            <button type="button" className="storm-play" onClick={onPlay} aria-label={playing ? 'Pause the storm' : 'Play the storm'}>
              {playing
                ? <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2.5v9M10 2.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                : <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>}
            </button>
            <div className="storm-scrubwrap">
              <input className="storm-scrub" type="range" min={start} max={end} step={0.25} value={Math.min(t, end)} onChange={(e) => onScrub(Number(e.target.value))}
                aria-label="Time along the storm track" aria-valuetext={now ? fmtDate(now.time) : undefined}
                style={{ '--p': progress, '--cat': color } as React.CSSProperties} />
              {marks.length > 0 && (
                <div className="storm-marks" ref={scrubRef} role="group" aria-label={isSim ? 'Jump to a lead time after the advisory (T0)' : 'Jump to hours after the first track point (T0)'}>
                  {shownMarks.map((m) => (
                    // a tick keeps its name for screen readers and on hover
                    <button key={m.label} type="button" className={m.tick ? 'is-tick' : undefined} style={{ left: pct(m.t) }} aria-pressed={Math.abs(t - m.t) < 0.5} onClick={() => onScrub(m.t)}
                      aria-label={m.label} title={isSim ? `${m.label} h after the simulated advisory` : `${m.label} h after the first track point`}>{m.tick ? '' : m.label}</button>
                  ))}
                </div>
              )}
            </div>
            <span className="storm-bar__time storm-bar__time--wide">{now ? fmtDate(now.time).replace(/, \d{4}/, '') : ''}</span>
            <div className="storm-speed" role="group" aria-label="Playback speed">
              {STORM_SPEEDS.map((v) => <button key={v} type="button" aria-pressed={speed === v} onClick={() => onSpeed(v)}>{v}×</button>)}
            </div>
          </div>
          <div className="storm-fold">
            <button type="button" className="storm-fold__btn" aria-expanded={layersOpen} aria-controls="storm-layers-body" onClick={() => setLayersOpen((o) => !o)}>
              Map layers <span className="storm-fold__meta">{Object.entries(layers).filter(([k, v]) => v && (k !== 'rain' || hasRain)).length} on</span>
              <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </button>
            {now?.pressure != null && <span className="storm-fold__meta">{now.pressure} hPa</span>}
            {sim && !sim.panel && <button type="button" className="storm-bar__link" onClick={sim.onPanel}>Show forecast &amp; risk panel</button>}
            {riskPanel && <button type="button" className="storm-bar__link" onClick={riskPanel}>Show region risk panel</button>}
          </div>
          {layersOpen && (
            <div id="storm-layers-body" className="storm-fold__body">
              <LayerToggles layers={layers} onLayer={onLayer} color={color} hasRain={hasRain} isSim={isSim} reached={reached} storm={storm} compare={sim?.compare ?? null} />
          {isSim ? (
            <p className="storm-bar__note">
              Hypothetical storm: track, cone, winds, pressure and rain are generated by stated rules ({custom ? 'built in the app from your points' : 'risk/simulation.py'}), not by a weather model or PAGASA. Wind speed and direction are modelled from the storm's wind, size and motion. Winds use the same scale as the past storms (JTWC 1-minute × 0.93).
            </p>
          ) : (
            <p className="storm-bar__note">
              Winds are JTWC 1-minute values × 0.93 on PAGASA's scale; they can differ from PAGASA's official class. Rings show where such winds could occur, not measured winds on land. Wind speed and direction layers are modelled from the track's wind and size. Past storms have no rainfall data.
              {storm.size_source === 'JMA' && ' JMA sizes use 30-kt winds and are wider by definition than JTWC sizes.'}
            </p>
          )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Space (px) the floating cards cover on the left (forecast panel, region card) and at the bottom
 * (cyclone controls), so the camera can frame a storm in the part of the map that is still visible.
 */
function mapInsets() {
  const vw = window.innerWidth, vh = window.innerHeight;
  let left = 0, bottom = 0;
  for (const el of document.querySelectorAll<HTMLElement>('.landing .region-card')) {
    const r = el.getBoundingClientRect();
    if (r.width && r.left < 60 && r.right < vw * 0.6) left = Math.max(left, r.right + 12);
  }
  for (const el of document.querySelectorAll<HTMLElement>('.landing .storm-bar, .landing .storm-mini')) {
    const r = el.getBoundingClientRect();
    // only a card in the lower part of the screen shortens the open area
    if (r.width && r.top > vh * 0.3) bottom = Math.max(bottom, vh - r.top + 12);
  }
  return { left, bottom };
}

const LAYER_GROUPS: [string, (keyof StormLayers)[]][] = [
  ['Storm', ['trajectory', 'projected', 'intensity', 'rings']],
  ['Weather', ['windSpeed', 'windDir', 'rain']],
  ['Impact', ['regions']],
];

/**
 * Map layer switches, which double as the legend (each shows its own swatch). aria-pressed toggles,
 * 44 px tall on touch. Rainfall is only available for simulated storms: past storm files have no rain.
 */
function LayerToggles({ layers, onLayer, color, hasRain, isSim, reached, storm, compare }: {
  layers: StormLayers; onLayer: (k: keyof StormLayers) => void; color: string; hasRain: boolean; isSim: boolean; reached: number; storm: AnyStorm; compare: string | null;
}) {
  const ring = storm.size_source && storm.size_source !== 'SIM' ? `${storm.outer_threshold_kt}-kt (${storm.size_source})` : '34-kt, 50, 64';
  const items: [keyof StormLayers, React.ReactNode, React.ReactNode, string?][] = [
    ['trajectory', <i className="lg lg--past" style={{ background: color }} />, 'Trajectory'],
    ['projected', <i className="lg lg--ahead" />, isSim ? 'Forecast path & cone' : 'Track ahead'],
    ['intensity', <i className="lg lg--intensity" />, 'Intensity'],
    ['rings', <i className="lg lg--wind" style={{ borderColor: color }} />, `Wind rings ${ring}`],
    ['windSpeed', <i className="lg lg--speed" />, 'Wind speed'],
    ['windDir', <i className="lg lg--dir">➤</i>, 'Wind direction'],
    ['rain', <i className="lg lg--rain" />, isSim ? 'Rainfall (simulated)' : 'Rainfall', hasRain ? undefined : 'Past storm files have no rainfall data; rain is shown only for simulated storms'],
    ['regions', <i className="lg lg--hit" />, <><strong>{reached}</strong>&nbsp;region{reached === 1 ? '' : 's'} within 100 km</>],
  ];
  return (
    <>
      <div className="storm-layers" role="group" aria-label="Map layers">
        {/* grouped for phones (Storm / Weather / Impact); on larger screens the groups are display: contents, one row as before */}
        {LAYER_GROUPS.map(([name, keys]) => (
          <div key={name} className="storm-layers__grp" role="group" aria-label={name}>
            <span className="storm-layers__h" aria-hidden="true">{name}</span>
            {items.filter(([k]) => keys.includes(k)).map(([k, sw, label, off]) => (
              <button key={k} type="button" aria-pressed={layers[k] && !off} disabled={!!off} title={off} onClick={() => onLayer(k)}>
                <span aria-hidden="true">{sw}</span>{label}
              </button>
            ))}
          </div>
        ))}
        {compare && <span className="storm-layers__note"><i className="lg lg--ahead" style={{ borderTopColor: COMPARE_COLOR }} aria-hidden="true" />{compare} (past)</span>}
      </div>
      {(layers.windSpeed || layers.windDir || (layers.rain && hasRain)) && (
        <div className="storm-scales">
          {(layers.windSpeed || layers.windDir) && (
            <p><span>Wind, km/h <small>(modelled)</small></span>{WIND_BANDS.slice().reverse().map((b) => <span key={b.label} className="storm-scales__sw"><i style={{ background: b.color }} aria-hidden="true" />{b.label}</span>)}</p>
          )}
          {layers.rain && hasRain && (
            <p><span>Rain, mm/h <small>(simulated)</small></span>{([['light', '< 2.5'], ['moderate', '2.5–7.5'], ['heavy', '7.5–15'], ['extreme', '≥ 15']] as const).map(([k, l]) => (
              <span key={k} className="storm-scales__sw"><i style={{ background: RAIN_COLORS[k] }} aria-hidden="true" />{k[0].toUpperCase() + k.slice(1)} {l}</span>
            ))}</p>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Scenario controls for Typhoon Amihan or Bagwis: forward speed and peak intensity. Each is a
 * segmented pill group (same pattern as the playback speed). A change loads that scenario's backend
 * file, so the track, cone, rainfall, timeline and risk score all follow; the risk score is shown
 * here too, so the effect of a change is seen without opening the panel.
 */
function SimControls({ sim }: { sim: SimBar }) {
  const { index, meta, scen, busy } = sim;
  // preset storm: speed and peak intensity are fixed parts of the scenario, shown like the track
  const [, speedId, intensityId] = meta.default.split('-');
  const sp = index.controls.speed.find((o) => o.id === speedId), it = index.controls.intensity.find((o) => o.id === intensityId);
  return (
    <div className="sim-bar">
      <p className="sim-banner" role="note"><strong>Hypothetical simulation</strong> · fictional storm · not a PAGASA advisory or warning</p>
      <div className="sim-controls" aria-busy={busy}>
        <div className="sim-controls__group sim-controls__group--track"><span className="sim-controls__label">Track</span><span className="sim-controls__fixed" title={meta.description}>Towards {meta.focus}</span></div>
        {sp && <div className="sim-controls__group"><span className="sim-controls__label">Speed</span><span className="sim-controls__fixed" title={sp.description}>{sp.label} · {sp.kph} km/h</span></div>}
        {it && <div className="sim-controls__group"><span className="sim-controls__label">Peak intensity</span><span className="sim-controls__fixed" title={it.label}>{it.short} · {scen?.summary.peak_wind_kph ?? it.peak_kph} km/h</span></div>}
        {scen && (
          <div className="sim-controls__score" aria-live="polite" title="Simulated risk score, from past storms (0–100)">
            <span>Risk</span><b>{scen.risk.score.toFixed(0)}</b><small>{scen.risk.level}</small>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Controls for the custom storm. Track: click the map to add points one by one, or draw the course
 * with the pointer held down (Fitts: the whole map is the target); a drawn course is simplified to at
 * most CUSTOM_LIMITS.points points. Plotted points can be dragged on the map, or typed as
 * coordinates (keyboard and screen-reader users, and exact positions).
 * Parameters: peak wind and forward speed sliders, size and rain as three-way pills. Every change
 * rebuilds the storm at once (Doherty), and the panel, map and exposure follow.
 */
const SIZES = [[0.75, 'Compact'], [1, 'Average'], [1.3, 'Large']] as const;
const MOIST = [[0.7, 'Drier'], [1, 'Typical'], [1.4, 'Wetter']] as const;
function CustomControls({ input, onChange, plotting, onPlotting, view, panel, onPanel }: {
  input: CustomInput; onChange: (c: CustomInput) => void; plotting: PlotMode; onPlotting: (v: PlotMode) => void; view: SimView | null; panel: boolean; onPanel: () => void;
}) {
  const [x0, x1] = CUSTOM_LIMITS.lon, [y0, y1] = CUSTOM_LIMITS.lat;
  const setPoint = (i: number, j: 0 | 1, v: number) => {
    if (Number.isNaN(v)) return;
    const pts = input.points.map((p) => [...p] as [number, number]);
    pts[i][j] = round2(Math.max(j ? y0 : x0, Math.min(j ? y1 : x1, v)));
    onChange({ ...input, points: pts });
  };
  const cat = input.peakKph >= 185 ? 'STY' : input.peakKph >= 118 ? 'TY' : input.peakKph >= 89 ? 'STS' : input.peakKph >= 62 ? 'TS' : 'TD';
  const full = input.points.length >= CUSTOM_LIMITS.points;
  return (
    <div className="sim-bar sim-custom">
      <p className="sim-banner" role="note"><strong>Hypothetical simulation</strong> · storm you plot · not a PAGASA advisory or warning</p>
      <div className="sim-custom__points">
        <div className="storm-speed" role="group" aria-label="Plot the track">
          <button type="button" aria-pressed={plotting === 'click'} onClick={() => onPlotting(plotting === 'click' ? false : 'click')} disabled={full && plotting !== 'click'}>{plotting === 'click' ? 'Done' : 'Click points'}</button>
          <button type="button" aria-pressed={plotting === 'draw'} onClick={() => onPlotting(plotting === 'draw' ? false : 'draw')}>{plotting === 'draw' ? 'Cancel drawing' : 'Draw course'}</button>
          <button type="button" onClick={() => { onChange({ ...input, points: [] }); onPlotting(plotting || 'click'); }}>New track</button>
          <button type="button" onClick={() => onChange({ ...input, points: input.points.slice(0, -1) })} disabled={!input.points.length}>Undo</button>
        </div>
        <p id="plot-hint" className="sim-custom__hint" aria-live="polite">
          {plotting === 'draw' ? `Hold and drag on the map along the storm's course, from where it starts. It becomes up to ${CUSTOM_LIMITS.points} points and replaces the current track. Esc to cancel.`
            : plotting ? (full ? `Maximum ${CUSTOM_LIMITS.points} points. Press Done.` : `Click the map to add point ${input.points.length + 1} (in the order the storm moves, up to ${CUSTOM_LIMITS.points}). Drag a point to move it. Esc to finish.`)
            : input.points.length < 2 ? 'Click points or draw the course on the map (at least two points).' : `${input.points.length} points · T0 is the first point · drag a point on the map to move it`}
        </p>
      </div>
      {!plotting && (<>
      <details className="sim-custom__coords">
        <summary>Coordinates ({input.points.length})</summary>
        <ol>
          {input.points.map(([lon, lat], i) => (
            <li key={i}>
              <span>{i + 1}</span>
              <label>Lon <input type="number" step="0.1" min={x0} max={x1} value={lon} onChange={(e) => setPoint(i, 0, e.target.valueAsNumber)} aria-label={`Point ${i + 1} longitude, degrees east`} /></label>
              <label>Lat <input type="number" step="0.1" min={y0} max={y1} value={lat} onChange={(e) => setPoint(i, 1, e.target.valueAsNumber)} aria-label={`Point ${i + 1} latitude, degrees north`} /></label>
              <button type="button" onClick={() => onChange({ ...input, points: input.points.filter((_, k) => k !== i) })} aria-label={`Remove point ${i + 1}`}>×</button>
            </li>
          ))}
        </ol>
        <button type="button" className="storm-bar__link" disabled={full} onClick={() => {
          const last = input.points[input.points.length - 1] ?? [128, 12];
          onChange({ ...input, points: [...input.points, [round2(Math.max(x0, last[0] - 2)), last[1]]] });
        }}>+ Add a point 2° west of the last</button>
      </details>
      <div className="sim-controls">
        <label className="sim-custom__slider">
          <span className="sim-controls__label">Peak wind</span>
          <input type="range" min={CUSTOM_LIMITS.peak[0]} max={CUSTOM_LIMITS.peak[1]} step={5} value={input.peakKph} onChange={(e) => onChange({ ...input, peakKph: Number(e.target.value) })} aria-valuetext={`${input.peakKph} km/h, ${cat}`} />
          <b style={{ color: CATEGORY_COLOR[cat] }}>{cat} {input.peakKph}<small> km/h</small></b>
        </label>
        <label className="sim-custom__slider">
          <span className="sim-controls__label">Speed</span>
          <input type="range" min={CUSTOM_LIMITS.speed[0]} max={CUSTOM_LIMITS.speed[1]} step={1} value={input.speedKph} onChange={(e) => onChange({ ...input, speedKph: Number(e.target.value) })} aria-valuetext={`${input.speedKph} km/h`} />
          <b>{input.speedKph}<small> km/h</small></b>
        </label>
        {([['size', 'Size', SIZES], ['moisture', 'Rain', MOIST]] as const).map(([key, label, opts]) => (
          <div key={key} className="sim-controls__group" role="group" aria-label={`Custom storm ${label.toLowerCase()}`}>
            <span className="sim-controls__label">{label}</span>
            <div className="storm-speed">
              {opts.map(([v, l]) => <button key={l} type="button" aria-pressed={input[key] === v} onClick={() => onChange({ ...input, [key]: v })}>{l}</button>)}
            </div>
          </div>
        ))}
      </div>
      <p className="storm-bar__note">
        {view ? <>{view.summary.landfall ? `Landfall in ${view.summary.landfall.region_short} at T+${Math.round(view.summary.landfall.hour)} h` : 'No landfall on this track'} · {view.regions.filter((r) => r.within_100km).length} regions within 100 km. Press play to score each region’s risk against past storms like it (Region risk tab).</>
          : 'Plot at least two points to build the storm.'}
        {view && !panel && <> <button type="button" className="storm-bar__link" onClick={onPanel}>Show forecast &amp; exposure panel</button></>}
      </p>
      </>)}
    </div>
  );
}
