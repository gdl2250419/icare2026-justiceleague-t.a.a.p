/**
 * Landing page: a full-screen 3D map with an intro, a guided tour and a details drawer.
 *
 * Structure and interaction pattern follow the reference site the team supplied (full-bleed map,
 * centred welcome with a round play button, a tour card with prev / pause / next, a right-hand
 * drawer for details). All text, the mark and the colours here are our own.
 *
 * - Jakob's Law: the map pans, tilts and zooms like every web map people already use
 *   (drag, right-drag, wheel), with +/− and reset buttons at the right edge.
 * - Hick's Law: the intro offers one primary action (start the tour) and one quiet alternative.
 * - Miller's Law: the tour stops at 8 provinces, each with one key fact.
 * - Fitts's Law: the play button is 96 px; tour controls are 48 px; the drawer CTA spans the drawer.
 * - Map engine: CesiumJS globe with offline topography (CesiumMap.ts); falls back to the three.js
 *   terrain map (MapScene.ts) if Cesium fails to start or loses its GPU context.
 * - Doherty Threshold: the intro renders immediately; three.js and the terrain load behind it.
 * - Proximity: each tour card keeps the province, its key fact and its controls in one block.
 * - Cyclone simulation (Cesium only): one toggle in the top-right action bar (Fitts + Jakob). Its
 *   controls appear only while it is on (Hick's Law, progressive disclosure), grouped in one bar
 *   (Common Region). The toggle has a distinct amber "on" state (Von Restorff), and the storm starts
 *   moving in the same frame as the click (Doherty Threshold).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Feature, MultiPolygon } from 'geojson';
import outline from '../data/generated/ph-outline.json';
import { useData } from '../state/DataContext';
import { href } from '../state/router';
import { rationale, suggestedAction, type Province } from '../data/model';
import { regionSummaries, TOP_N, type RegionSummary } from '../data/regions';
import { povertyColor } from '../lib/scales';
import { IllustrativeBadge } from '../components/ui';
import { MapNav, RegionPovertyLegend } from '../components/MapChrome';
import type { MapScene } from '../sim/MapScene';
import type { CesiumMap } from '../sim/CesiumMap';
import { closestPass, stormCategory, swathAt } from '../sim/track';
import type { TrackPoint } from '../data/cyclones';
import { stormCatalog, type StormArchive, type StormOption } from '../data/stormCatalog';
import { StormSearch } from '../components/StormSearch';

/** The landing map runs on CesiumJS; the three.js map is the fallback if Cesium cannot start. */
type LandingMap = MapScene | CesiumMap;
type Engine = 'cesium' | 'three';
import './landing.css';

const TOUR_SIZE = 8;
const STEP_MS = 8000;
/** Storm playback: at 1×, a 60-hour track plays in about 25 s (same pace as the Simulation page). */
const HOURS_PER_SEC = 2.4;
/** Long tracks (10+ days) are played faster, so any storm takes at most about this long at 1×. */
const MAX_PLAY_SECONDS = 30;
/** Default storm: Yolanda (Haiyan) 2013 from the IBTrACS archive. */
const DEFAULT_STORM = 'ib:2013306N07162';
const STORM_SPEEDS = [1, 2, 4] as const;

type Phase = 'intro' | 'tour' | 'explore';
type Drawer = null | { kind: 'about' } | { kind: 'province'; id: string };

export default function Landing({ onDemo }: { onDemo: () => void }) {
  const { status, provinces, bench, analogs, scenarios } = useData();
  const [phase, setPhase] = useState<Phase>('intro');
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [progress, setProgress] = useState(0);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [region, setRegion] = useState<string | null>(null);
  const [engine, setEngine] = useState<Engine>('cesium');
  const [contours, setContours] = useState(true);
  const credit = useRef<HTMLDivElement>(null);
  const [mapState, setMapState] = useState<'loading' | 'ready' | 'terrain' | 'flat' | 'nowebgl'>('loading');
  /** Region information card: which region, and which province was clicked (if any). */
  const [sel, setSel] = useState<{ region: string; provinceId: string | null } | null>(null);
  const regions = useMemo(() => regionSummaries(provinces), [provinces]);

  /* ---------- cyclone simulation state ---------- */
  const [storm, setStorm] = useState(false);
  const [stormKey, setStormKey] = useState(DEFAULT_STORM);
  /** ~1,000 IBTrACS storms (1.3 MB), loaded in the background once the map is up, so the toggle stays instant. */
  const [archive, setArchive] = useState<StormArchive | null>(null);
  const [stormT, setStormT] = useState(0);
  const [stormPlaying, setStormPlaying] = useState(false);
  const [stormSpeed, setStormSpeed] = useState<(typeof STORM_SPEEDS)[number]>(1);
  /** Past typhoons + hypothetical incoming scenarios, searchable in the control bar. */
  const catalog = useMemo(() => (analogs.length ? stormCatalog(archive, analogs, scenarios, provinces) : []), [archive, analogs, scenarios, provinces]);
  const stormOpt = catalog.find((o) => o.key === stormKey) ?? catalog[0];
  const track = storm && stormOpt ? stormOpt.track : null;
  const stormEnd = track ? track[track.length - 1].t : 0;
  // throttled to half-hour steps so React re-renders the card and bar only when the answer can change
  const tKey = Math.round(stormT * 2) / 2;
  const impact = useMemo(() => (track ? swathAt(track, tKey, provinces) : null), [track, tKey, provinces]);

  const tour = useMemo(
    () => provinces.filter((p) => p.lat != null && p.lon != null).sort((a, b) => a.priorityRank - b.priorityRank).slice(0, TOUR_SIZE),
    [provinces],
  );
  const current = tour[step];

  /* ---------- the 3D map (loaded after first paint) ---------- */
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<LandingMap | null>(null);
  // the scene is created once; this ref always points at the latest click handler
  const selectRef = useRef<(p: Province | null) => void>(() => {});
  useEffect(() => {
    const el = host.current;
    if (!el || !provinces.length) return;
    let alive = true;
    let scene: LandingMap | null = null;
    setMapState('loading');
    const wire = (m: LandingMap) => {
      sceneRef.current = m;
      setMapState('ready');
      m.onTerrain = (st) => setMapState(st);
      m.onHover = () => setRegion(m.activeRegion);
      m.onSelect = (p) => selectRef.current(p);
      m.onUserMove = () => setPlaying(false); // grabbing the map pauses the tour
    };
    const startThree = () => import('../sim/MapScene').then(({ MapScene, webglAvailable }) => {
      if (!alive || !host.current) return;
      if (!webglAvailable()) { setMapState('nowebgl'); return; }
      try {
        scene = new MapScene(host.current, outline as unknown as Feature<MultiPolygon>, provinces, {
          theme: 'blue',
          quality: (navigator.hardwareConcurrency ?? 8) <= 4 ? 'low' : 'high',
          markerStyle: 'neutral',
          home: { target: [0, 0, 0.5], position: [0.5, 19.5, 14.5] },
        });
      } catch (e) { console.error(e); setMapState('nowebgl'); return; }
      wire(scene);
      scene.onContextLost = () => setMapState('nowebgl');
    });
    if (engine === 'cesium') {
      import('../sim/CesiumMap').then(({ CesiumMap }) => {
        if (!alive || !host.current) return;
        try {
          scene = new CesiumMap(host.current, outline as unknown as Feature<MultiPolygon>, provinces, credit.current ?? undefined);
        } catch (e) {
          console.warn('[Landing] Cesium could not start, using the three.js map', e);
          setEngine('three');
          return;
        }
        wire(scene);
        scene.onContextLost = () => setEngine('three');
      }).catch((e) => { console.warn('[Landing] Cesium failed to load, using the three.js map', e); if (alive) setEngine('three'); });
    } else {
      startThree();
    }
    return () => { alive = false; scene?.dispose(); sceneRef.current = null; el.replaceChildren(); };
  }, [provinces, engine]);

  useEffect(() => {
    const m = sceneRef.current;
    if (m && 'setContours' in m) m.setContours(contours);
  }, [contours, mapState]);

  /* ---------- tour: camera + region colours follow the step ---------- */
  useEffect(() => {
    const s = sceneRef.current;
    if (!s || phase !== 'tour' || !current) return;
    s.flyTo(current.lon!, current.lat!, 3.4, 2.4);
    s.setFocusRing(current.lon!, current.lat!);
    s.setLockedRegion(current.region);
    setRegion(s.activeRegion);
  }, [phase, current, mapState]);

  useEffect(() => {
    const s = sceneRef.current;
    if (!s || phase === 'tour') return;
    s.setFocusRing(null);
    s.setLockedRegion(null);
    setRegion(null);
    if (phase === 'explore') s.resetView();
  }, [phase]);

  /* ---------- cyclone simulation: map layers, playback ---------- */
  const mapReady = mapState !== 'loading' && mapState !== 'nowebgl';
  const hadTrack = useRef(false);
  const band = stormOpt?.band;
  useEffect(() => {
    const m = sceneRef.current;
    if (!m || !('setStorm' in m)) return;
    m.setStorm(track, band);
    if (track) m.frameStorm();
    else if (hadTrack.current) m.resetView();
    hadTrack.current = !!track;
  }, [track, band, mapReady]);
  useEffect(() => {
    const m = sceneRef.current;
    if (m && 'setStormTime' in m) m.setStormTime(stormT);
  }, [stormT, track, mapReady]);
  useEffect(() => {
    const m = sceneRef.current;
    if (!m || !('setStormHits' in m)) return;
    const now = impact?.rows.filter((r) => r.inWindNow) ?? [];
    m.setStormHits(now.map((r) => r.p.id), now.slice(0, 4).map((r) => r.p.id));
    setRegion(m.activeRegion);
  }, [impact, mapReady]);
  useEffect(() => {
    if (!stormPlaying || !track) return;
    let raf = 0, last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      setStormT((prev) => {
        const next = prev + dt * Math.max(HOURS_PER_SEC, stormEnd / MAX_PLAY_SECONDS) * stormSpeed;
        if (next >= stormEnd) { setStormPlaying(false); return stormEnd; }
        return next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [stormPlaying, stormSpeed, stormEnd, track]);

  useEffect(() => {
    if (!mapReady || archive) return;
    let alive = true;
    const load = () => import('../data/generated/storms.json').then((m) => { if (alive) setArchive(m.default as unknown as StormArchive); });
    const idle = window.requestIdleCallback ? window.requestIdleCallback(load, { timeout: 3000 }) : window.setTimeout(load, 1500);
    return () => { alive = false; if (window.cancelIdleCallback) window.cancelIdleCallback(idle); else clearTimeout(idle); };
  }, [mapReady, archive]);

  const toggleStorm = useCallback(() => {
    if (storm) { setStorm(false); setStormPlaying(false); return; }
    // Doherty: the storm appears and starts moving straight away
    setStorm(true); setStormT(stormOpt ? approachTime(stormOpt.track) : 0); setStormPlaying(true);
    setDrawer(null);
    if (phase !== 'explore') setPhase('explore');
  }, [storm, phase, stormOpt]);
  // Doherty: a chosen storm loads and starts playing at once
  const pickStorm = (key: string) => { const o = catalog.find((x) => x.key === key); setStormKey(key); setStormT(o ? approachTime(o.track) : 0); setStormPlaying(true); };
  const toggleStormPlay = useCallback(() => {
    setStormPlaying((p) => { if (!p && stormT >= stormEnd) setStormT(track ? approachTime(track) : 0); return !p; });
  }, [stormT, stormEnd, track]);

  const go = useCallback((d: number) => {
    setProgress(0);
    setStep((i) => (i + d + tour.length) % Math.max(1, tour.length));
  }, [tour.length]);

  // auto-advance (paused while the drawer is open or the user is exploring)
  useEffect(() => {
    if (phase !== 'tour' || !playing || drawer || sel) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = now - last; last = now;
      setProgress((p) => {
        const n = p + (document.hidden ? 0 : dt / STEP_MS);
        if (n >= 1) { queueMicrotask(() => go(1)); return 1; }
        return n;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, playing, drawer, sel, step, go]);

  /* ---------- click-to-zoom + region card ---------- */
  /** Space the card covers (left on desktop, bottom sheet on phones), so the camera frames the region beside it. */
  const cardInset = () => (window.innerWidth > 720 ? { left: 28 + 400 + 24, bottom: 0 } : { left: 0, bottom: Math.round(window.innerHeight * 0.62) + 8 });
  const openRegion = useCallback((regionCode: string, provinceId: string | null) => {
    const m = sceneRef.current;
    setSel({ region: regionCode, provinceId }); // Doherty: the card appears in the same frame as the click
    setPlaying(false);
    setDrawer(null);
    if (!m) return;
    m.setLockedRegion(regionCode);
    const p = provinceId ? provinces.find((x) => x.id === provinceId) : null;
    m.setFocusRing(p?.lon ?? null, p?.lat ?? undefined);
    if ('focusRegion' in m) { const inset = cardInset(); m.focusRegion(regionCode, inset.left, 1.6, inset.bottom); }
    else if (p) m.flyTo(p.lon!, p.lat!, 6);
    setRegion(m.activeRegion);
  }, [provinces]);
  const closeRegion = useCallback((zoomOut = true) => {
    const m = sceneRef.current;
    setSel(null);
    if (!m) return;
    if (zoomOut) { if ('restoreView' in m) m.restoreView(); else m.resetView(); }
    if (phase === 'tour' && current) { m.setLockedRegion(current.region); m.setFocusRing(current.lon!, current.lat!); }
    else { m.setLockedRegion(null); m.setFocusRing(null); }
    setRegion(m.activeRegion);
  }, [phase, current]);
  selectRef.current = (p) => {
    const m = sceneRef.current;
    if (p) openRegion(p.region, p.id);
    else if (sel) closeRegion(false); // clicking open sea closes the card and leaves the camera where it is
    else if (m) setRegion(m.activeRegion);
  };
  const pickProvince = (p: Province) => {
    setSel((v) => (v ? { ...v, provinceId: p.id } : v));
    sceneRef.current?.setFocusRing(p.lon ?? null, p.lat ?? undefined);
  };

  /* ---------- keyboard ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if ((t.tagName === 'CANVAS' && e.key !== 'Escape') || t.tagName === 'INPUT') return; // arrows pan the map when it has focus
      if (e.key === 'Escape') {
        if (drawer) setDrawer(null);
        else if (sel) closeRegion();
        else if (phase === 'tour') setPhase('explore');
        else if (storm) toggleStorm();
      } else if (storm && e.code === 'Space' && !['BUTTON', 'SELECT', 'A'].includes(t.tagName)) { e.preventDefault(); toggleStormPlay(); }
      else if (phase === 'tour' && !drawer && e.key === 'ArrowRight') go(1);
      else if (phase === 'tour' && !drawer && e.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, drawer, go, sel, closeRegion, storm, toggleStorm, toggleStormPlay]);

  const start = () => { setStorm(false); setStormPlaying(false); setStep(0); setProgress(0); setPlaying(true); setPhase('tour'); };
  const drawerProvince = drawer?.kind === 'province' ? provinces.find((p) => p.id === drawer.id) : undefined;

  return (
    <div className={`landing${sel ? ' has-card' : ''}${storm ? ' has-storm' : ''}`}>
      <div className="landing__map" ref={host} />
      {mapState === 'nowebgl' && <div className="landing__nomap">The 3D map is not available in this browser. The tour and every page still work.</div>}

      <header className="landing__top">
        <a className="landing__brand" href={href({ page: 'home' })} aria-label="Risk Overlap Explorer home">
          <span className="landing__mark" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 18 18"><circle cx="6" cy="9" r="4.5" fill="none" stroke="#fff" strokeWidth="1.6" /><circle cx="12" cy="9" r="4.5" fill="none" stroke="#7fd3c8" strokeWidth="1.6" /></svg>
          </span>
          <span>Risk Overlap Explorer</span>
        </a>
        <nav className="landing__links" aria-label="Landing">
          <button type="button" className="landing__link" onClick={() => { setPlaying(false); setDrawer({ kind: 'about' }); }} aria-haspopup="dialog"><span className="lk-long">About the platform</span><span className="lk-short">About</span></button>
          <button type="button" className="landing__link landing__link--wide" onClick={onDemo} aria-haspopup="dialog">Presenter demo</button>
          {engine === 'cesium' && mapState !== 'nowebgl'
            ? (
              <button type="button" className={`landing__link landing__link--storm${storm ? ' is-on' : ''}`} aria-pressed={storm} onClick={toggleStorm} disabled={!mapReady || !catalog.length} title={storm ? 'Turn the cyclone simulation off (Esc)' : 'Replay any typhoon that entered the PAR since 1977'}>
                <CycloneIcon spinning={storm && stormPlaying} />
                <span className="lk-long">Cyclone simulation</span><span className="lk-short">Cyclone</span>
              </button>
            )
            : <a className="landing__link landing__link--storm" href={href({ page: 'simulation' })}><CycloneIcon spinning={false} /><span className="lk-long">Cyclone simulation</span><span className="lk-short">Cyclone</span></a>}
          <a className="landing__link landing__link--solid" href={href({ page: 'overview' })}><span className="lk-long">Open dashboard →</span><span className="lk-short">Dashboard →</span></a>
        </nav>
      </header>

      {phase === 'intro' && (
        <section className="landing__intro" aria-labelledby="landing-title">
          <p className="landing__eyebrow">Welcome to</p>
          <h1 id="landing-title">Risk Overlap Explorer</h1>
          <p className="landing__sub">Where thin disaster budgets, poverty and typhoon exposure meet, across 81 Philippine provinces.</p>
          <button type="button" className="landing__play" onClick={start} disabled={status !== 'ready'} aria-describedby="landing-play-label">
            <span className="landing__pulse" aria-hidden="true" />
            <span className="landing__pulse landing__pulse--2" aria-hidden="true" />
            <svg width="30" height="30" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>
            <span className="sr-only">Start the tour</span>
          </button>
          <p id="landing-play-label" className="landing__playlabel">{status === 'ready' ? 'Start the tour' : 'Loading data…'}</p>
          <button type="button" className="landing__quiet" onClick={() => setPhase('explore')}>or explore the map yourself</button>
        </section>
      )}

      {phase === 'tour' && current && !sel && !storm && (
        <section className="tour-card" aria-live="polite" aria-label="Guided tour">
          <p className="tour-card__eyebrow">Priority #{current.priorityRank} · {current.region}</p>
          <h2 className="tour-card__title">{current.name}</h2>
          <p className="tour-card__fact">{keyFact(current, bench.budgetMedian)}</p>
          <button type="button" className="tour-card__more" onClick={() => { setPlaying(false); setDrawer({ kind: 'province', id: current.id }); }} aria-haspopup="dialog">
            More information
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M5 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
          <div className="tour-card__controls">
            <button type="button" className="tour-btn" onClick={() => go(-1)} aria-label="Previous province">
              <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden="true"><path d="M9 3 5 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </button>
            <button type="button" className="tour-btn tour-btn--ring" onClick={() => setPlaying((v) => !v)} aria-label={playing ? 'Pause tour' : 'Resume tour'}>
              <svg className="tour-ring" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">
                <circle cx="24" cy="24" r="21" fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="3" />
                <circle cx="24" cy="24" r="21" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray={132} strokeDashoffset={132 * (1 - progress)} transform="rotate(-90 24 24)" />
              </svg>
              {playing
                ? <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2.5v9M10 2.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                : <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>}
            </button>
            <button type="button" className="tour-btn" onClick={() => go(1)} aria-label="Next province">
              <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden="true"><path d="M5 3l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </button>
            <span className="tour-card__count">{step + 1} / {tour.length}</span>
            <button type="button" className="tour-card__exit" onClick={() => setPhase('explore')}>Exit tour</button>
          </div>
        </section>
      )}

      {phase === 'explore' && !sel && !storm && (
        <section className="explore-card" aria-label="Explore">
          <p>Drag to move · right-drag to tilt · scroll to zoom. Hover a province to colour its region by poverty; click it to zoom in and see the region's numbers.</p>
          <button type="button" className="tour-card__more" onClick={start}>Restart the tour</button>
        </section>
      )}

      {engine === 'cesium' && mapState === 'terrain' && (
        <button type="button" className="landing__topo" aria-pressed={contours} onClick={() => setContours((v) => !v)}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 11c2-3 4-3 6-1s4 2 6-1M2 7c2-3 4-3 6-1s4 2 6-1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          Contours {contours ? 'on' : 'off'}
        </button>
      )}
      <div className="landing__cesium-credit" ref={credit} />
      {mapState !== 'nowebgl' && sceneRef.current && (
        <MapNav dark onZoomIn={() => sceneRef.current?.zoomBy(0.7)} onZoomOut={() => sceneRef.current?.zoomBy(1.4)} onReset={() => sceneRef.current?.resetView()} />
      )}
      <RegionPovertyLegend region={region} dark />

      <p className="landing__credit">
        Poverty: PSA 2023 · Disaster funds: BLGF LDRRMF · Elevation: AWS Terrain Tiles ({engine === 'cesium' ? '×16 relief, contours every 200 m' : '×22 relief'})
        {mapState === 'loading' || mapState === 'ready' ? ' · loading terrain…' : ''}
        {' · '}<span className="landing__illus">{storm ? (stormOpt?.kind === 'scenario' ? 'Storm: hypothetical scenario, not a forecast' : 'Storm: IBTrACS best track') : 'Priority uses illustrative storm exposure'}</span>
      </p>

      {storm && track && impact && stormOpt && (
        <StormBar
          catalog={catalog} storm={stormOpt} onStorm={pickStorm} newestRecord={archive?.newestRecord ?? null} loading={!archive}
          t={stormT} end={stormEnd} onScrub={(v) => { setStormPlaying(false); setStormT(v); }}
          playing={stormPlaying} onPlay={toggleStormPlay}
          speed={stormSpeed} onSpeed={setStormSpeed}
          now={impact.now} inWind={impact.rows.filter((r) => r.inWindNow).length}
          onClose={toggleStorm}
        />
      )}

      {sel && regions.get(sel.region) && (
        <RegionCard
          key={sel.region}
          r={regions.get(sel.region)!}
          selected={sel.provinceId ? provinces.find((p) => p.id === sel.provinceId) ?? null : null}
          budgetMedian={bench.budgetMedian}
          onClose={() => closeRegion()}
          onPick={pickProvince}
          inTour={phase === 'tour'}
          storm={track && impact && stormOpt ? regionStorm(track, impact, regions.get(sel.region)!, stormOpt) : null}
        />
      )}

      {drawer && (
        <DrawerPanel onClose={() => setDrawer(null)} title={drawer.kind === 'about' ? 'About the platform' : drawerProvince?.name ?? ''}>
          {drawer.kind === 'about' ? <AboutBody /> : drawerProvince && <ProvinceBody p={drawerProvince} bench={bench} />}
        </DrawerPanel>
      )}
    </div>
  );
}

/** One fact per stop (Miller's Law), always from the official data, never from the illustrative exposure. */
function keyFact(p: Province, budgetMedian: number) {
  const parts: string[] = [];
  if (p.poverty2023 != null) parts.push(`${p.poverty2023.toFixed(1)}% of people below the poverty line (2023)`);
  if (p.ldrrmfPerCapita2023 != null) parts.push(`₱${p.ldrrmfPerCapita2023.toLocaleString()} disaster fund per person${p.ldrrmfPerCapita2023 < budgetMedian ? ', below the median' : ''}`);
  return parts.join(' · ') || 'Limited data for this province.';
}

function DrawerPanel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => prev?.focus?.();
  }, []);
  return (
    <aside className="drawer" role="dialog" aria-modal="false" aria-labelledby="drawer-title">
      <div className="drawer__head">
        <h2 id="drawer-title">{title}</h2>
        <button ref={closeRef} type="button" className="drawer__close" onClick={onClose} aria-label="Close panel">
          <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className="drawer__body">{children}</div>
    </aside>
  );
}

function ProvinceBody({ p, bench }: { p: Province; bench: { povertyMedian: number; budgetMedian: number; utilMedian: number } }) {
  const pov = p.poverty.find((x) => x.year === 2023);
  return (
    <>
      <p className="drawer__eyebrow">Priority #{p.priorityRank} of 81 · {p.region}</p>
      <dl className="drawer__facts">
        <div><dt>Poverty incidence, 2023</dt><dd>{p.poverty2023 != null ? `${p.poverty2023.toFixed(1)}%` : 'n/a'}{pov?.ciLow != null && pov.ciHigh != null && <small> (90% CI {pov.ciLow.toFixed(1)}–{pov.ciHigh.toFixed(1)})</small>}</dd></div>
        <div><dt>Disaster fund per person, 2023</dt><dd>{p.ldrrmfPerCapita2023 != null ? `₱${p.ldrrmfPerCapita2023.toLocaleString()}` : 'n/a'}<small> (median ₱{Math.round(bench.budgetMedian).toLocaleString()})</small></dd></div>
        <div><dt>Storm exposure <IllustrativeBadge /></dt><dd>{p.analogHits.length ? `${p.analogHits.length} past storm track${p.analogHits.length > 1 ? 's' : ''} within 150 km` : 'No analog track within 150 km'}</dd></div>
      </dl>
      {p.lowPrecision && <p className="drawer__warn">The poverty estimate here has low precision (CV above 20%). Read it as a range.</p>}
      <h3>Why it ranks here</h3>
      <ul>{rationale(p, bench).map((r) => <li key={r}>{r}</li>)}</ul>
      <h3>A first action to consider</h3>
      <p>{suggestedAction(p)}</p>
      <p className="drawer__caveat">The overlap shows where needs coincide. It does not show that one causes another.</p>
      <a className="drawer__cta" href={href({ page: 'area', id: p.id })}>Open the full profile</a>
      <a className="drawer__secondary" href={href({ page: 'priorities' })}>See all 81 provinces ranked</a>
    </>
  );
}

function AboutBody() {
  return (
    <>
      <p>This platform helps decision makers see where three pressures overlap in the same province:</p>
      <ul>
        <li><strong>Thin local disaster funds</strong>: LDRRMF per person (BLGF, 2023).</li>
        <li><strong>High poverty</strong>: poverty incidence (PSA, 2023), with its confidence interval.</li>
        <li><strong>Typhoon exposure</strong>: distance to nine past storm tracks. <IllustrativeBadge /></li>
      </ul>
      <p>Each province gets a priority rank from these three. You can change the weights on the Priorities page.</p>
      <h3>Sources</h3>
      <p className="drawer__sources">Poverty: PSA Official Poverty Statistics 2023. Disaster funds: BLGF LDRRMF 2023. Storm tracks: approximate, from public records (illustrative). Elevation: AWS Terrain Tiles (SRTM, GMTED2010, ETOPO1), relief exaggerated. Coastline: Natural Earth. 3D globe: CesiumJS.</p>
      <p className="drawer__caveat">How strongly the three move together is shown, with its uncertainty, on the Correlations page. Correlation is not causation: the ranking is a starting point for discussion, not a finding.</p>
      <a className="drawer__cta" href={href({ page: 'overview' })}>Open the dashboard</a>
      <a className="drawer__secondary" href={href({ page: 'method' })}>Method, data sources and limits</a>
    </>
  );
}

/**
 * Region information card (Law of Common Region: one container, with chunked groups inside).
 * Progressive disclosure (Hick's + Miller's Law): five headline facts and the clicked province first;
 * the full province list and the dashboard sit behind clear actions.
 */
function RegionCard({ r, selected, budgetMedian, onClose, onPick, inTour, storm }: {
  r: RegionSummary; selected: Province | null; budgetMedian: number; onClose: () => void; onPick: (p: Province) => void; inTour: boolean;
  storm: RegionStorm | null;
}) {
  const [showAll, setShowAll] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);
  const maxPov = Math.max(...r.provinces.map((p) => p.poverty2023 ?? 0), 1);
  return (
    <aside className="region-card" role="dialog" aria-modal="false" aria-labelledby="region-card-title">
      <header className="region-card__head">
        <div>
          <p className="region-card__eyebrow">Region · {r.code}</p>
          <h2 id="region-card-title">{r.name}</h2>
        </div>
        <button ref={closeRef} type="button" className="region-card__close" onClick={onClose} aria-label="Close and zoom out">
          <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </header>

      <section className="region-card__group" aria-label="At a glance">
        <div className="region-stat">
          <span className="region-stat__label">Poverty</span>
          <span className="region-stat__value">{r.poverty != null ? `${r.poverty.toFixed(1)}%` : 'n/a'}</span>
          <span className="region-stat__note">2023 · weighted</span>
        </div>
        <div className="region-stat">
          <span className="region-stat__label">Rank</span>
          <span className="region-stat__value">#{r.povertyRank}<small> of {r.regionCount}</small></span>
          <span className="region-stat__note">#1 = poorest</span>
        </div>
        <div className="region-stat">
          <span className="region-stat__label">Fund / person</span>
          <span className="region-stat__value">{r.fundPerPerson != null ? `₱${Math.round(r.fundPerPerson).toLocaleString()}` : 'n/a'}</span>
          <span className="region-stat__note">median ₱{Math.round(budgetMedian).toLocaleString()}</span>
        </div>
      </section>

      <ul className="region-card__context">
        {r.poorest && r.poorest.poverty2023 != null && <li>Poorest province: <strong>{r.poorest.name}</strong>, {r.poorest.poverty2023.toFixed(1)}%</li>}
        <li><strong>{r.inTopN} of {r.provinces.length}</strong> provinces are in the national top {TOP_N} for overlap priority <span className="region-card__illus" title="Overlap priority includes an illustrative storm-exposure index">illustrative exposure</span></li>
      </ul>

      {storm && (
        <section className="region-card__storm" aria-label="Storm impact" aria-live="polite">
          <p className="region-card__eyebrow">{storm.past ? 'Past storm' : 'Storm scenario'} · {storm.label} <span className="region-card__illus">{storm.past ? 'approx. track' : 'hypothetical'}</span></p>
          <div className="region-card__group">
            <div className={`region-stat${storm.inWind ? ' region-stat--alert' : ''}`}>
              <span className="region-stat__label">In wind field</span>
              <span className="region-stat__value">{storm.inWind}</span>
              <span className="region-stat__note">provinces, now</span>
            </div>
            <div className="region-stat">
              <span className="region-stat__label">Reached</span>
              <span className="region-stat__value">{storm.reached}<small> of {storm.total}</small></span>
              <span className="region-stat__note">so far</span>
            </div>
            <div className="region-stat">
              <span className="region-stat__label">Closest pass</span>
              <span className="region-stat__value">{storm.pass ? `${Math.round(storm.pass.km)} km` : 'n/a'}</span>
              <span className="region-stat__note">{storm.pass ? `+${Math.round(storm.pass.t)} h · ${storm.pass.p.name}` : ''}</span>
            </div>
          </div>
          {storm.poorK > 0 && <p className="region-card__stormnote">About <strong>{storm.poorK >= 1000 ? `${(storm.poorK / 1000).toFixed(1)} million` : `${Math.round(storm.poorK).toLocaleString()} thousand`}</strong> people in poverty (PSA 2023) live in the provinces reached so far.</p>}
        </section>
      )}

      {selected && (
        <section className="region-card__pick" style={{ borderLeftColor: povertyColor(selected.pPoverty) }} aria-label="Selected province">
          <div>
            <p className="region-card__eyebrow">Selected province</p>
            <h3>{selected.name}</h3>
            <p className="region-card__pickfacts">{selected.poverty2023 != null ? `${selected.poverty2023.toFixed(1)}% poor` : 'Poverty n/a'} · Priority #{selected.priorityRank} of 81</p>
          </div>
          <a className="region-card__cta" href={href({ page: 'area', id: selected.id })}>Open profile →</a>
        </section>
      )}

      <button type="button" className="region-card__toggle" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
        {showAll ? 'Hide' : 'Show'} all {r.provinces.length} provinces
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style={{ transform: showAll ? 'rotate(180deg)' : undefined }}><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      </button>
      {showAll && (
        <ol className="region-card__list">
          {r.provinces.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} aria-current={selected?.id === p.id ? 'true' : undefined}>
                <i style={{ background: povertyColor(p.pPoverty) }} aria-hidden="true" />
                <span className="region-card__pname">{p.name}</span>
                <span className="region-card__bar" aria-hidden="true"><b style={{ width: `${((p.poverty2023 ?? 0) / maxPov) * 100}%`, background: povertyColor(p.pPoverty) }} /></span>
                <span className="region-card__pct">{p.poverty2023 != null ? `${p.poverty2023.toFixed(0)}%` : 'n/a'}</span>
              </button>
            </li>
          ))}
        </ol>
      )}

      <footer className="region-card__actions">
        <button type="button" className="region-card__back" onClick={onClose}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M9 3 5 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          {inTour ? 'Back to the tour' : 'Zoom out'}
        </button>
        <a className="region-card__link" href={href({ page: 'priorities' })}>National ranking →</a>
      </footer>
      <p className="region-card__note">Regional figures average the provincial PSA estimates, weighted by population; they are close to, not the same as, official regional figures. NCR is not in this dataset.</p>
    </aside>
  );
}

interface RegionStorm {
  label: string; past: boolean; inWind: number; reached: number; total: number; poorK: number;
  pass: ReturnType<typeof closestPass>;
}

/** Storm context for one region, from the same screening heuristic as the Simulation page. */
function regionStorm(track: TrackPoint[], impact: ReturnType<typeof swathAt>, r: RegionSummary, s: StormOption): RegionStorm {
  const rows = impact.rows.filter((x) => x.p.region === r.code);
  return {
    label: s.label,
    past: s.kind !== 'scenario',
    inWind: rows.filter((x) => x.inWindNow).length,
    reached: rows.length,
    total: r.provinces.length,
    poorK: rows.reduce((sum, x) => sum + (x.p.poverty.find((v) => v.year === 2023)?.poorPopK ?? 0), 0),
    pass: closestPass(track, r.provinces),
  };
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
 * Compact simulation control bar (Law of Common Region: status, playback and legend in one container).
 * Fitts's Law: 44 px play button and a full-width scrubber. Miller's Law: five legend entries.
 */
function StormBar({ catalog, storm, onStorm, newestRecord, loading, t, end, onScrub, playing, onPlay, speed, onSpeed, now, inWind, onClose }: {
  catalog: StormOption[]; storm: StormOption; onStorm: (key: string) => void; newestRecord: string | null; loading: boolean;
  t: number; end: number; onScrub: (t: number) => void; playing: boolean; onPlay: () => void;
  speed: (typeof STORM_SPEEDS)[number]; onSpeed: (s: (typeof STORM_SPEEDS)[number]) => void;
  now: TrackPoint; inWind: number; onClose: () => void;
}) {
  const cat = stormCategory(now.wind);
  return (
    <section className="storm-bar" aria-label="Cyclone simulation controls">
      <div className="storm-bar__row storm-bar__row--head">
        <span className="storm-chip" style={{ '--cat': cat.color } as React.CSSProperties} aria-live="polite">
          <i aria-hidden="true" />{cat.name}<b>{Math.round(now.wind)} km/h</b>
        </span>
        <StormSearch options={catalog} selected={storm} onSelect={onStorm} newestRecord={newestRecord} loading={loading} />
        <button type="button" className="storm-bar__close" onClick={onClose} aria-label="Turn the cyclone simulation off">
          <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className="storm-bar__row">
        <button type="button" className="storm-play" onClick={onPlay} aria-label={playing ? 'Pause the storm' : 'Play the storm'}>
          {playing
            ? <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2.5v9M10 2.5v9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
            : <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 2v10l8-5z" fill="currentColor" /></svg>}
        </button>
        <input
          className="storm-scrub" type="range" min={0} max={end} step={0.25} value={t}
          onChange={(e) => onScrub(Number(e.target.value))}
          aria-label="Hours since the start of the storm track" aria-valuetext={`${Math.round(t)} hours`}
          style={{ '--p': `${(t / Math.max(1, end)) * 100}%`, '--cat': cat.color } as React.CSSProperties}
        />
        <span className="storm-bar__time">+{Math.round(t)} h</span>
        <div className="storm-speed" role="group" aria-label="Playback speed">
          {STORM_SPEEDS.map((v) => <button key={v} type="button" aria-pressed={speed === v} onClick={() => onSpeed(v)}>{v}×</button>)}
        </div>
      </div>
      <ul className="storm-legend">
        <li><i className="lg lg--past" style={{ background: cat.color }} />Track so far</li>
        <li><i className="lg lg--ahead" />Track ahead</li>
        <li><i className="lg lg--cone" />{storm.band === 'swath' ? 'Wind swath' : 'Forecast cone'}</li>
        <li><i className="lg lg--wind" style={{ borderColor: cat.color }} />Damaging winds</li>
        <li><i className="lg lg--hit" /><strong>{inWind}</strong>&nbsp;province{inWind === 1 ? '' : 's'} in it now</li>
      </ul>
      <p className="storm-bar__note">
        {storm.note}
        {' '}<a href={href({ page: 'simulation' })}>Full simulation →</a>
      </p>
    </section>
  );
}

/**
 * Where playback starts: 12 h before the storm first comes within reach of the framed view (west of
 * 140°E, 0–28°N). Long IBTrACS tracks often begin far out in the Pacific; the scrubber still reaches t = 0.
 */
function approachTime(track: TrackPoint[]) {
  const first = track.find((p) => p.lon <= 140 && p.lat >= 0 && p.lat <= 28);
  return first ? Math.max(track[0].t, first.t - 12) : track[0].t;
}
