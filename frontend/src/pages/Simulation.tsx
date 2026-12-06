/**
 * Tropical cyclone simulation (flagship view).
 *
 * React owns the state (scenario, time, layers). CycloneScene owns rendering. Playback advances
 * `t` with requestAnimationFrame. The scene only receives setTime(), so React re-renders are
 * limited to the HUD and the impact panel (the panel is throttled to 0.5 h steps).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Feature, MultiPolygon } from 'geojson';
import outline from '../data/generated/ph-outline.json';
import { useData } from '../state/DataContext';
import { CycloneScene, webglAvailable, type Layers, type Quality } from '../sim/CycloneScene';
import { Cyclone2D } from '../sim/Cyclone2D';
import { impactsAt, scenarioTrack } from '../sim/track';
import { ErrorState, IllustrativeBadge, Loading, Segmented, Takeaway } from '../components/ui';
import { GestureHint, MapNav, RegionPovertyLegend } from '../components/MapChrome';
import { href } from '../state/router';
import './simulation.css';

type Mode = '3d' | '2d';
const SPEEDS = [1, 2, 4] as const;
const HOURS_PER_SEC = 2.4; // at 1×, a 60-hour track plays in about 25 s

/** Demo-mode remote control: other components dispatch `sim:command` events. */
export type SimCommand = { action: 'play' | 'pause' | 'reset'; scenario?: string; analog?: string; t?: number };

export default function Simulation() {
  const { status, error, retry, provinces, analogs, scenarios, bench } = useData();
  const [scenarioId, setScenarioId] = useState('ev-approach');
  const scenario = scenarios.find((s) => s.id === scenarioId) ?? scenarios[0];
  const [analogId, setAnalogId] = useState<string | 'none'>('haiyan-2013');
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [mode, setMode] = useState<Mode>(() => (webglAvailable() ? '3d' : '2d'));
  const [quality, setQuality] = useState<Quality>(() => ((navigator.hardwareConcurrency ?? 8) <= 4 ? 'low' : 'high'));
  const [notice, setNotice] = useState<string | null>(mode === '2d' ? '3D is not available in this browser, so the 2D view is shown.' : null);
  const [layers, setLayers] = useState<Layers>({ cone: true, wind: true, rain: true, surge: true, markers: true });
  const [follow, setFollow] = useState(true);
  const [region, setRegion] = useState<string | null>(null);
  const [terrain, setTerrain] = useState<'loading' | 'terrain' | 'flat'>('loading');
  /** Set when the presenter picks "High" by hand: the automatic downgrade then stays off. */
  const forcedHigh = useRef(false);

  const track = useMemo(() => (scenario && analogs.length ? scenarioTrack(scenario, analogs) : []), [scenario, analogs]);
  const T = track.length ? track[track.length - 1].t : 0;
  const analog = analogs.find((a) => a.id === analogId);

  /* ---------- 3D scene lifecycle ---------- */
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<CycloneScene | null>(null);
  useEffect(() => {
    if (mode !== '3d' || !host.current || !provinces.length) return;
    let scene: CycloneScene;
    try {
      scene = new CycloneScene(host.current, outline as unknown as Feature<MultiPolygon>, provinces, quality);
    } catch (e) {
      console.error(e);
      setMode('2d'); setNotice('3D could not start, so the 2D view is shown.');
      return;
    }
    if (!forcedHigh.current) scene.onQualityDrop = () => { setQuality('low'); setNotice('Switched to performance mode to keep the animation smooth.'); };
    scene.onHover = () => setRegion(scene.activeRegion);
    scene.onSelect = () => setRegion(scene.activeRegion);
    scene.onTerrain = setTerrain;
    scene.onUserMove = () => setFollow(false);
    scene.onContextLost = () => { setMode('2d'); setNotice('The graphics context was lost, so the 2D view is shown.'); };
    sceneRef.current = scene;
    return () => { scene.dispose(); sceneRef.current = null; };
    // quality is a constructor option, so a change rebuilds the scene
  }, [mode, quality, provinces]);

  useEffect(() => { sceneRef.current?.setTrack(track, analog?.track); }, [track, analog, mode, quality, provinces]);
  useEffect(() => { sceneRef.current?.setTime(t); }, [t, mode, quality]);
  useEffect(() => { sceneRef.current?.setLayers(layers); }, [layers, mode, quality]);
  useEffect(() => { sceneRef.current?.setFollow(follow); }, [follow, mode, quality]);

  /* ---------- playback ---------- */
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const step = (now: number) => {
      const dt = (now - last) / 1000; last = now;
      setT((prev) => {
        const next = prev + dt * HOURS_PER_SEC * speed;
        if (next >= T) { setPlaying(false); return T; }
        return next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, T]);

  const togglePlay = useCallback(() => {
    setPlaying((p) => { if (!p && t >= T) setT(0); return !p; });
  }, [t, T]);

  // keyboard: Space = play/pause (when focus is not in a form control)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON', 'TEXTAREA'].includes(tag)) { e.preventDefault(); togglePlay(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay]);

  // demo-mode remote control
  useEffect(() => {
    const on = (e: Event) => {
      const c = (e as CustomEvent<SimCommand>).detail;
      if (c.scenario) setScenarioId(c.scenario);
      if (c.analog) setAnalogId(c.analog);
      if (c.t != null) setT(c.t);
      if (c.action === 'play') { setFollow(true); setPlaying(true); }
      if (c.action === 'pause') setPlaying(false);
      if (c.action === 'reset') { setPlaying(false); setT(0); sceneRef.current?.resetView(); }
    };
    window.addEventListener('sim:command', on);
    return () => window.removeEventListener('sim:command', on);
  }, []);

  // reset time when the scenario changes
  useEffect(() => { setT(0); setPlaying(false); }, [scenarioId]);

  /* ---------- impact (throttled to 0.5 h) ---------- */
  const tKey = Math.round(t * 2) / 2;
  const impact = useMemo(() => (track.length ? impactsAt(track, tKey, provinces, bench.budgetMedian) : null), [track, tKey, provinces, bench.budgetMedian]);
  const topImpact = impact?.rows.slice(0, 4) ?? [];
  const labelKey = topImpact.map((r) => r.p.id).join('|');
  useEffect(() => { sceneRef.current?.setLabels(topImpact.map((r) => ({ id: r.p.id, text: r.p.name }))); }, [labelKey, mode, quality]); // eslint-disable-line react-hooks/exhaustive-deps
  const hitIds = useMemo(() => new Set(impact?.rows.filter((r) => r.inWindNow).map((r) => r.p.id)), [impact]);

  if (status === 'error') return <ErrorState message={error} onRetry={retry} />;
  if (status === 'loading' || !scenario || !impact) return <Loading height={600} label="Preparing simulation…" />;

  const now = impact.now;

  return (
    <>
      <div className="sim-head">
        <div>
          <span className="eyebrow">Tropical cyclone simulation</span>
          <h1>Who is in the path, and how well-resourced are they?</h1>
        </div>
        <div className="sim-disclaimer" role="note">
          <IllustrativeBadge label="Simulation" />
          <span><strong>Hypothetical scenario</strong> built from historical analog tracks. It is not a forecast and not a guaranteed outcome.</span>
        </div>
      </div>

      <Takeaway meta={<><span>{scenario.description}</span></>}>
        {impact.rows.length
          ? <>So far, the path has passed near <strong>{impact.rows.length} provinces</strong>, home to about <strong>{(impact.poorK / 1000).toFixed(2)} million poor people</strong> (PSA 2023). <strong>{impact.underFunded}</strong> of them have below-median disaster funding per person.</>
          : <>Press play to see which provinces fall inside the damaging-wind zone, and how their poverty and disaster budgets compare.</>}
      </Takeaway>

      <div className="sim-layout">
        <section className="sim-stage card" aria-label="Simulation view" data-demo="sim-stage">
          <div className="sim-viewport">
            {mode === '3d'
              ? <div ref={host} className="sim-canvas" />
              : <Cyclone2D track={track} analog={analog?.track} t={t} provinces={provinces} hitIds={hitIds} showCone={layers.cone} />}
            {mode === '3d' && <MapNav onZoomIn={() => sceneRef.current?.zoomBy(0.7)} onZoomOut={() => sceneRef.current?.zoomBy(1.4)} onReset={() => { sceneRef.current?.resetView(); setFollow(true); }} />}
            {mode === '3d' && <RegionPovertyLegend region={region} />}
            {mode === '3d' && terrain === 'loading' && <div className="sim-terrain-note" role="status">Loading terrain…</div>}
            <div className="sim-hud" aria-live="off">
              <div><span>Time</span><strong>T+{Math.floor(t)} h</strong></div>
              <div><span>Position</span><strong>{now.lat.toFixed(1)}°N {now.lon.toFixed(1)}°E</strong></div>
              <div><span>Sustained wind*</span><strong>{Math.round(now.wind)} km/h</strong></div>
            </div>
            <div className="sim-legend">
              <span><i style={{ background: '#5b2a86' }} />Scenario track</span>
              <span><i style={{ background: '#5b2a86', opacity: 0.3 }} />Uncertainty cone</span>
              {analog && <span><i style={{ background: '#0b7268' }} />Analog: {analog.name}</span>}
              <span><i style={{ background: '#c2502b' }} />{mode === '3d' ? 'Column height' : 'Dot colour'} = overlap score</span>
            </div>
            {notice && <div className="sim-notice" role="status">{notice} <button className="btn btn--ghost" onClick={() => setNotice(null)} aria-label="Dismiss notice">×</button></div>}
          </div>

          {/* Timeline. Fitts's Law: a large play button and a full-width scrubber */}
          <div className="sim-timeline" data-demo="sim-timeline">
            <button className="btn btn--primary icon-btn sim-play" onClick={togglePlay} aria-label={playing ? 'Pause simulation' : 'Play simulation'}>
              {playing
                ? <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="2" width="4" height="14" fill="currentColor" /><rect x="11" y="2" width="4" height="14" fill="currentColor" /></svg>
                : <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 2v14l12-7z" fill="currentColor" /></svg>}
            </button>
            <div style={{ flex: 1, display: 'grid', gap: 2 }}>
              <label htmlFor="sim-t" className="sr-only">Simulation time in hours</label>
              <input id="sim-t" type="range" min={0} max={T} step={0.5} value={t}
                onChange={(e) => { setPlaying(false); setT(+e.target.value); }}
                aria-valuetext={`T plus ${Math.floor(t)} hours`} />
              <div className="sim-ticks" aria-hidden="true">{Array.from({ length: Math.floor(T / 12) + 1 }, (_, k) => k * 12).map((h) => <span key={h} style={{ left: `${(h / T) * 100}%` }}>{h} h</span>)}</div>
            </div>
            <Segmented label="Playback speed" value={String(speed) as '1' | '2' | '4'} onChange={(v) => setSpeed(+v as 1 | 2 | 4)}
              options={SPEEDS.map((s) => ({ value: String(s) as '1' | '2' | '4', label: `${s}×` }))} />
          </div>
          {mode === '3d' ? <GestureHint three /> : null}
          <p className="card__sub" style={{ marginTop: 2 }}>*Wind values are approximate, taken from the analog storm. Space = play/pause.{terrain === 'terrain' && mode === '3d' ? ' Terrain: AWS Terrain Tiles (SRTM/GMTED/ETOPO1), height exaggerated ×22.' : ''}{terrain === 'flat' && mode === '3d' ? ' Terrain could not load, so the coastline is shown flat.' : ''}</p>
        </section>

        <aside className="sim-side">
          <section className="card" data-demo="sim-controls">
            <h2 className="sim-h">Scenario</h2>
            <label className="field">Hypothetical storm path
              <select value={scenarioId} onChange={(e) => setScenarioId(e.target.value)}>
                {scenarios.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <Segmented label="Rendering" value={mode} onChange={(m) => { if (m === '3d' && !webglAvailable()) { setNotice('3D is not available on this device.'); return; } setMode(m); }}
                options={[{ value: '3d', label: '3D' }, { value: '2d', label: '2D' }]} />
              {mode === '3d' && <Segmented label="Quality" value={quality} onChange={(q) => { forcedHigh.current = q === 'high'; setQuality(q); }} options={[{ value: 'high', label: 'High' }, { value: 'low', label: 'Performance' }]} />}
            </div>
            <fieldset className="sim-layers">
              <legend>Layers</legend>
              {([['cone', 'Uncertainty cone'], ['wind', 'Wind field'], ['rain', 'Rainfall'], ['surge', 'Storm-surge zone (indicative)'], ['markers', 'Province columns']] as [keyof Layers, string][]).map(([k, label]) => (
                <label key={k}><input type="checkbox" checked={layers[k]} disabled={mode === '2d' && k !== 'cone'} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />{label}</label>
              ))}
              {mode === '3d' && <label><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />Camera follows storm</label>}
            </fieldset>
          </section>

          <section className="card" data-demo="sim-analogs">
            <div className="card__head" style={{ marginBottom: 8 }}><h2 className="sim-h">Historical analogs</h2><IllustrativeBadge label="External, approx." /></div>
            <div className="analog-list" role="radiogroup" aria-label="Compare with a historical storm">
              {[{ id: 'none' as const }, ...analogs.filter((a) => scenario.analogIds.includes(a.id))].map((a) => {
                if (a.id === 'none') return <label key="none" className="analog"><input type="radio" name="analog" checked={analogId === 'none'} onChange={() => setAnalogId('none')} /><span>No comparison</span></label>;
                const an = analogs.find((x) => x.id === a.id)!;
                return (
                  <label key={an.id} className="analog">
                    <input type="radio" name="analog" checked={analogId === an.id} onChange={() => setAnalogId(an.id)} />
                    <span>
                      <strong>{an.name} / {an.localName} ({an.month} {an.year})</strong>
                      <span className="analog__meta">Peak ≈ {an.peakWindKmh} km/h · ~{an.deathsReported.toLocaleString()} deaths reported (NDRRMC)</span>
                      <span className="analog__meta">{an.impactNote}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </section>

          <section className="card" aria-labelledby="imp-h" data-demo="sim-impact">
            <h2 id="imp-h" className="sim-h">Most exposed, least resourced</h2>
            <p className="card__sub" style={{ marginBottom: 8 }}>Provinces near the path so far, ranked by overlap score</p>
            {impact.rows.length === 0 ? <p className="card__sub">No provinces in the path yet.</p> : (
              <ol className="impact-list">
                {impact.rows.slice(0, 7).map((r) => (
                  <li key={r.p.id} className={r.inWindNow ? 'is-now' : ''}>
                    <a href={href({ page: 'area', id: r.p.id })}>{r.p.name}</a>
                    <span>{r.p.poverty2023}% poor · ₱{r.p.ldrrmfPerCapita2023}/person{(r.p.ldrrmfPerCapita2023 ?? 1e9) < bench.budgetMedian ? ' · below-median fund' : ''}</span>
                    {r.inWindNow && <em>In wind field now</em>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
