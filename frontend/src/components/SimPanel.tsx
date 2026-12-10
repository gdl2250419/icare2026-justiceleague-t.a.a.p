/**
 * Panel for a HYPOTHETICAL storm (cyclone mode, Upcoming group): Typhoon Amihan or Bagwis (backend
 * scenario files, /api/simulation/<id>, risk/simulation.py) or a custom storm plotted in the app.
 * Tabs: what to do and by when (Act: the backend's storm action windows applied to each region's hours
 * to impact, risk/decision.py); its simulated forecast; its exposure, region by region, next to each region's backend
 * priority class and score; a 0–100 risk score built from past storms; the past storms it was
 * compared with. A custom storm has no risk score (the backend makes those); its past storms are matched in the browser.
 *
 * Nothing is scored here, and the backend's priority results are shown as given. Three kinds of
 * content sit side by side and are always tagged:
 * - SIMULATED (amber): the forecast, cone, rainfall and risk score: made up for the demonstration.
 * - HISTORICAL (violet): past storms and their recorded impacts: observations from the backend.
 * - BACKEND MODEL (teal): the regions' priority classes, scores and factors, unchanged.
 *
 * - Common Region: the same glass card and stat tiles as the region card; three tabs (Hick's Law:
 *   forecast, score, past storms) so each view stays short.
 * - Von Restorff: the disclaimer is the one amber strip, always at the top.
 * - Fitts's Law: 44 px tabs, whole rows clickable (a timeline row scrubs the storm there, a region
 *   row opens its card, a past storm's map button draws its track next to the forecast).
 */
import { useMemo, useState } from 'react';
import type { RegionsResponse, SimulationAnalog, SimulationIndexResponse } from '../api/contract.gen';
import { CATEGORY_COLOR, CLASS_ORDER, CLASS_STYLE, categoryColor, fmtDate, fmtDay, fmtNum, fmtScore, stormTitle, type AnyStorm, type SimView } from '../api/model';
import { RAIN_COLORS } from '../sim/fields';
import { useStorm } from '../api/client';
import { COMPARE_COLOR } from '../sim/stormLayer';
import { NEUTRAL_COLOR, RISK_LEVELS, RISK_WEIGHTS, type RegionRisk as RegionRiskT, type RiskMap } from '../sim/regionRisk';
import { fmtCount, fmtLead, stormPlan, type Guide, type RegionPlan } from '../api/decision';
import { href } from '../state/router';
import { CUSTOM_ID } from '../sim/customStorm';
import { AgencyTags } from './decision';
import { SheetHandle } from './Sheet';
import { useSheet } from './useSheet';

type Tab = 'regions' | 'act' | 'forecast' | 'exposure' | 'risk' | 'past';
const RAIN_LABEL: Record<string, string> = { light: 'Light', moderate: 'Moderate', heavy: 'Heavy', extreme: 'Extreme' };
const LEVEL_COLOR: Record<string, string> = { Low: '#7fd3c8', Moderate: '#f4c542', High: '#f08a24', 'Very high': '#d7263d' };
/** Wind scale for the intensity indicator, km/h (the backend's PAGASA classes: TD, TS 62+, STS 89+, TY 118+, STY 185+). */
const SCALE = [['TD', 0], ['TS', 62], ['STS', 89], ['TY', 118], ['STY', 185]] as const;
const SCALE_MAX = 300;
const ARROWS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

export function SimTag({ kind = 'sim' }: { kind?: 'sim' | 'hist' }) {
  return kind === 'sim' ? <span className="sim-tag">Simulated</span> : <span className="sim-tag sim-tag--hist">Historical</span>;
}

const rel = (h: number) => (h === 0 ? 'T0' : `T${h > 0 ? '+' : '−'}${Math.abs(Math.round(h))} h`);

export function SimPanel({ index, view: scen, regionNames, geo, nowHour, nowWind, nowCategory, onScrub, onRegion, compareSid, onCompare, onReplay, onClose, loading, pastNote = null, guide = null, regionRisk = null, onPlay }: {
  index: SimulationIndexResponse | null; view: SimView; regionNames: Map<string, string>; geo: RegionsResponse | undefined;
  /** playback time in hours relative to the advisory (T0) */
  nowHour: number; nowWind: number | null; nowCategory: string | null;
  onScrub: (hourRelT0: number) => void; onRegion: (psgc: string) => void;
  compareSid: string | null; onCompare: (sid: string | null) => void; onReplay: (sid: string) => void; onClose: () => void; loading: boolean;
  /** custom storm: why there are no past storms yet (library loading or unavailable) */
  pastNote?: string | null;
  /** decision guidance (risk/decision.py): the storm action windows and each region's flags */
  guide?: Guide | null;
  /** storm risk per region (null until the storm is played: every region neutral) */
  regionRisk?: RiskMap | null; onPlay?: () => void;
}) {
  // the Region risk tab opens first: it holds the play prompt, then the scores
  const [want, setTab] = useState<Tab>('regions');
  const sheet = useSheet('peek'); // phones only: a bottom sheet that starts small so the map stays visible
  const s = scen.summary;
  const lf = s.landfall;
  const risk = scen.risk;
  const land = useLandOutline(geo);
  const name = scen.custom ? 'The custom storm' : `Typhoon ${scen.name}`;
  const tabs: [Tab, string][] = [['regions', 'Region risk'], ...(guide ? [['act', 'Act'] as [Tab, string]] : []), ['forecast', 'Forecast'], ['exposure', 'Exposure']];
  if (risk) tabs.push(['risk', `Risk ${risk.score.toFixed(0)}`]);
  // a custom storm always has the tab, so a missing past-storm library is explained instead of hidden
  if (scen.analogs.length || scen.custom) tabs.push(['past', 'Past storms']);
  const tab = tabs.some(([id]) => id === want) ? want : tabs[0][0];
  return (
    <aside className={`region-card sim-panel ${sheet.className}`} role="dialog" aria-modal="false" aria-labelledby="sim-title" aria-busy={loading}>
      <SheetHandle state={sheet.state} setState={sheet.setState} label="the storm panel" hint="Pull up for region risk, actions, forecast and more" />
      <header className="region-card__head">
        <div>
          <p className="region-card__eyebrow">{scen.custom ? 'Custom storm' : `Upcoming storm · towards ${scen.focus}`} · <SimTag /></p>
          <h2 id="sim-title">{scen.custom ? 'Custom storm' : `Typhoon ${scen.name}`} <small className="sim-panel__id">{scen.storm_id}</small></h2>
        </div>
        <button type="button" className="region-card__close" onClick={onClose} aria-label="Hide the forecast panel">
          <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </header>
      <p className="sim-disclaimer" role="note"><strong>Hypothetical simulation.</strong> {name} is fictional. This is not a PAGASA advisory or warning; the app has no live forecast feed. Rainfall is simulated, not observed.</p>

      <div className="sim-tabs" role="tablist" aria-label="Simulated storm">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`sim-tab-${id}`} aria-selected={tab === id} aria-controls={`sim-pane-${id}`} onClick={() => { setTab(id); if (sheet.state === 'peek') sheet.setState('half'); }}>{label}</button>
        ))}
      </div>

      {tab === 'forecast' && (
        <section id="sim-pane-forecast" role="tabpanel" aria-labelledby="sim-tab-forecast" className="sim-pane">
          <div className="region-card__group">
            <div className="region-stat">
              <span className="region-stat__label">Intensity now</span>
              <span className="region-stat__value">{s.current_wind_kph}<small> km/h</small></span>
              <span className="region-stat__note">{s.current_category} · gusts {s.current_gust_kph}</span>
            </div>
            <div className="region-stat">
              <span className="region-stat__label">Forward speed</span>
              <span className="region-stat__value">{s.forward_speed_kph}<small> km/h</small></span>
              <span className="region-stat__note"><Arrow deg={s.heading_deg} /> moving {s.direction}</span>
            </div>
            <div className={`region-stat${lf ? ' region-stat--alert' : ''}`}>
              <span className="region-stat__label">Landfall</span>
              <span className="region-stat__value">{lf ? rel(lf.hour) : '—'}</span>
              <span className="region-stat__note">{lf ? `${lf.region_short}, ${lf.category}` : 'no landfall forecast'}</span>
            </div>
          </div>
          <IntensityScale wind={nowWind} category={nowCategory} peak={s.peak_wind_kph} />
          <p className="sim-facts">
            Advisory T0 {fmtDate(scen.issued)} · {s.current_pressure_hpa} hPa at {s.current_position[1].toFixed(1)}°N {s.current_position[0].toFixed(1)}°E ·
            peak {s.peak_category} {s.peak_wind_kph} km/h (gusts {s.peak_gust_kph}){lf && <> · landfall {fmtDate(lf.time)}</>} ·
            land within 100 km for about {Math.round(s.hours_land_within_100km)} h · simulated rain up to {s.peak_rain_mm_h} mm/h near the centre
          </p>

          <h3 className="sim-h3">Forecast timeline <SimTag /></h3>
          <ol className="sim-timeline">
            {scen.timeline.map((e, i) => {
              const next = scen.timeline[i + 1]?.hour ?? Infinity;
              const cur = nowHour >= e.hour && nowHour < next;
              return (
                <li key={e.hour}>
                  <button type="button" aria-current={cur ? 'step' : undefined} onClick={() => onScrub(e.hour)} title="Move the storm to this time">
                    <span className="sim-timeline__t">{rel(e.hour)}<small>{fmtDate(e.time).replace(/, \d{4}/, '').replace(/ UTC$/, '')}</small></span>
                    <span className="storm-search__cat" style={{ '--cat': categoryColor(e.category) } as React.CSSProperties}>{e.category ?? '—'}</span>
                    <span className="sim-timeline__w"><b>{e.wind_kph}</b> km/h<small>gusts {e.gust_kph} · {e.pressure_hpa} hPa</small></span>
                    <span className="sim-timeline__p">{e.phase}<small>cone ±{e.cone_radius_km} km · rain ≤ {e.rain_peak_mm_h} mm/h</small></span>
                  </button>
                </li>
              );
            })}
          </ol>

        </section>
      )}

      {tab === 'regions' && <RegionRisk risk={regionRisk} regionNames={regionNames} onRegion={onRegion} onPlay={onPlay} name={name}
        analogs={scen.analogs} pastNote={pastNote} compareSid={compareSid} onCompare={onCompare} onReplay={onReplay} />}

      {tab === 'act' && guide && <Act view={scen} guide={guide} nowHour={nowHour} onRegion={onRegion} onScrub={onScrub} risk={regionRisk} />}

      {tab === 'exposure' && <Exposure view={scen} onRegion={onRegion} />}

      {tab === 'risk' && risk && index && (
        <section id="sim-pane-risk" role="tabpanel" aria-labelledby="sim-tab-risk" className="sim-pane">
          <div className="sim-score" style={{ '--lvl': LEVEL_COLOR[risk.level] } as React.CSSProperties}>
            <div>
              <span className="region-stat__label">Simulated risk score <SimTag /></span>
              <span className="sim-score__value">{risk.score.toFixed(1)}<small> / 100</small></span>
              <span className="sim-score__level">{risk.level}</span>
            </div>
            <div className="sim-gauge" aria-hidden="true">
              {risk.levels.slice().reverse().map((l, i, all) => (
                <span key={l.label} style={{ left: `${l.min}%`, width: `${(all[i + 1]?.min ?? 100) - l.min}%`, background: LEVEL_COLOR[l.label] }} title={l.label} />
              ))}
              <b style={{ left: `${risk.score}%` }} />
            </div>
          </div>
          <p className="sim-facts">Compared with {index.history_storms_compared} past storms that came within 100 km of a region (1980–2025). Change the speed or intensity in the bar below and the backend's score for that scenario is shown.</p>
          <h3 className="sim-h3">What makes up the score</h3>
          <ul className="sim-parts">
            {risk.parts.map((p) => (
              <li key={p.id}>
                <div className="sim-parts__row">
                  <span>{p.label}</span>
                  <span className="region-card__bar" aria-hidden="true"><b style={{ width: `${p.value}%`, background: p.id === 'analogs' ? COMPARE_COLOR : '#7fd3c8' }} /></span>
                  <strong>{p.points.toFixed(1)}<small>/{p.weight}</small></strong>
                </div>
                <p>{p.explanation} {p.id === 'analogs' ? <SimTag kind="hist" /> : p.id === 'exposure' ? <span className="sim-tag sim-tag--model">Backend model</span> : <SimTag />}</p>
              </li>
            ))}
          </ul>
          <h3 className="sim-h3">Where exposure is greatest</h3>
          <ul className="sim-regions">
            {scen.regions.filter((r) => r.within_100km).sort((a, b) => b.proximity_weight * ((a.population_exposure ?? 0) + 1) - a.proximity_weight * ((b.population_exposure ?? 0) + 1)).map((r) => (
              <li key={r.region_psgc}>
                <button type="button" onClick={() => onRegion(r.region_psgc)}>
                  <i style={{ background: CLASS_STYLE[r.priority_classification].color }} aria-hidden="true" />
                  <span className="sim-regions__name">{r.region_short}<small>population exposure {fmtNum(r.population_exposure)} · vulnerability {fmtNum(r.socioeconomic_vulnerability)}</small></span>
                  <span className={`sim-level sim-level--${r.crossed ? 'hit' : 'near'}`}>{r.crossed ? 'Direct hit' : `${r.min_distance_km} km`}</span>
                  <span className="sim-regions__when">{r.max_center_wind_kph} km/h</span>
                </button>
              </li>
            ))}
          </ul>
          <details className="sim-method">
            <summary>How the score is calculated</summary>
            <ul>{index.method.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </details>
        </section>
      )}

      {tab === 'past' && (
        <section id="sim-pane-past" role="tabpanel" aria-labelledby="sim-tab-past" className="sim-pane">
          {!scen.analogs.length && <p className="sim-facts" role={pastNote?.startsWith('Loading') ? 'status' : 'alert'}>{pastNote ?? 'No past storm came close enough to this track to compare. Add points that reach the Philippines.'}</p>}
          <p className="sim-facts">{scen.custom
            ? <>The {scen.analogs.length} past storms most like your custom storm in path, forward speed and intensity, out of {index?.history_storms_compared ?? 'the'} compared, matched in your browser with the same rule as Amihan and Bagwis. Their tracks and impacts are <strong>historical observations</strong>; the Region risk tab scores each region with them when you press play. Pick <em>Map</em> to draw a track next to yours.</>
            : <>The {scen.analogs.length} past storms most like this scenario in path, forward speed and intensity, out of {index?.history_storms_compared}. Their tracks and impacts are <strong>historical observations</strong>; the score uses the top {index?.method.analogs_in_score}. Pick <em>Map</em> to draw a track next to the forecast.</>}</p>
          <ol className="sim-analogs">
            {scen.analogs.map((a, i) => (
              <Analog key={a.sid} a={a} rank={i + 1} regionNames={regionNames} land={land} sim={scen}
                shown={compareSid === a.sid} onCompare={() => onCompare(compareSid === a.sid ? null : a.sid)} onReplay={() => onReplay(a.sid)} />
            ))}
          </ol>
          <p className="region-card__note">Tracks: NOAA IBTrACS v04r01 via the backend. Impacts: DSWD DROMIC terminal reports (2020 onwards) and Red Cross 510 municipal data, where the backend has them. Winds are JTWC 1-minute values × 0.93, as everywhere in the app.</p>
        </section>
      )}
    </aside>
  );
}

/**
 * Region risk tab: every region's storm risk score, highest first, once the storm has been played.
 * Before that the regions are neutral and the tab says how to get a score (press play).
 */
function RegionRisk({ risk, regionNames, onRegion, onPlay, name, analogs, pastNote, compareSid, onCompare, onReplay, kind = 'sim' }: {
  risk: RiskMap | null; regionNames: Map<string, string>; onRegion: (psgc: string) => void; onPlay?: () => void; name: string;
  analogs: SimulationAnalog[]; pastNote: string | null; compareSid: string | null; onCompare: (sid: string | null) => void; onReplay: (sid: string) => void;
  kind?: 'sim' | 'hist';
}) {
  const used = (
    <PastStormsUsed analogs={analogs} note={pastNote} regionNames={regionNames} compareSid={compareSid} onCompare={onCompare} onReplay={onReplay} />
  );
  if (!risk) {
    return (
      <section id="sim-pane-regions" role="tabpanel" aria-labelledby="sim-tab-regions" className="sim-pane">
        <div className="sim-exposure__sum">
          <span className="region-stat__label">Storm risk per region {kind === 'sim' ? <SimTag /> : <span className="sim-tag">Calculated</span>}</span>
          <ul className="map-key__classes"><li><i style={{ background: NEUTRAL_COLOR }} aria-hidden="true" />No risk score yet: every region is neutral</li></ul>
          <p className="region-card__note">{name} has not been played yet. Press play to calculate each region’s risk by comparing this storm with past storms on path, intensity, size and forward speed.</p>
          {onPlay && <button type="button" className="sim-play" onClick={onPlay}>▶ Play the storm and calculate risk</button>}
        </div>
        {used}
      </section>
    );
  }
  const rows = [...risk.values()].sort((a, b) => b.score - a.score);
  const counts = RISK_LEVELS.map((l) => [l, rows.filter((r) => r.level === l.level).length] as const).filter(([, n]) => n);
  return (
    <section id="sim-pane-regions" role="tabpanel" aria-labelledby="sim-tab-regions" className="sim-pane">
      <div className="sim-exposure__sum">
        <span className="region-stat__label">Storm risk per region <SimTag /></span>
        <ul className="map-key__classes">
          {counts.map(([l, n]) => <li key={l.level}><i style={{ background: l.color }} aria-hidden="true" />{l.level}<b>{n}</b></li>)}
        </ul>
      </div>
      <ul className="sim-regions sim-regions--risk">
        {rows.map((r) => (
          <li key={r.psgc}>
            <button type="button" onClick={() => onRegion(r.psgc)}
              title={`Wind ${r.parts.wind} · duration ${r.parts.duration} · past storms ${r.parts.analogs} · vulnerability ${r.parts.vulnerability}`}>
              <i style={{ background: r.color }} aria-hidden="true" />
              <span className="sim-regions__name">{regionNames.get(r.psgc) ?? r.psgc}
                <small>{r.feltWindKph >= 39 ? `wind up to ${r.feltWindKph} km/h` : 'little wind'}{r.galeHours ? ` · ${Math.round(r.galeHours)} h at 89+ km/h` : ''} · {r.pastHits.length} of {analogs.length} similar past storms reached it</small>
              </span>
              <span className="sim-level">{r.level}</span>
              <span className="sim-regions__when"><b>{r.score.toFixed(0)}</b><small>/ 100</small></span>
            </button>
          </li>
        ))}
      </ul>
      <p className="region-card__note">
        Simulated, calculated in your browser when the storm was played. Hazard = wind felt in the region {RISK_WEIGHTS.wind * 100}% (from the storm’s
        intensity and size) + hours at storm force (89+ km/h) {RISK_WEIGHTS.duration * 100}% (longer for a slower storm) + what the most similar past
        storms did there {RISK_WEIGHTS.analogs * 100}% (matched on path, forward speed and intensity; see Past storms). Score = hazard × (0.6 + 0.4 ×
        the region’s backend exposure and vulnerability, factors B and C). Levels: very high ≥ 60, high ≥ 40, moderate ≥ 20. The backend’s priority
        scores and classes are not changed.
      </p>
      {used}
    </section>
  );
}

/**
 * The past storms the region risk was built from, most similar first: name, year, similarity and
 * its three parts, the regions they reached. Map draws one next to the storm; Replay plays it.
 */
function PastStormsUsed({ analogs, note, regionNames, compareSid, onCompare, onReplay }: {
  analogs: SimulationAnalog[]; note: string | null; regionNames: Map<string, string>; compareSid: string | null; onCompare: (sid: string | null) => void; onReplay: (sid: string) => void;
}) {
  return (
    <div className="sim-used">
      <h3 className="sim-h3">Past storms used in this score <SimTag kind="hist" /></h3>
      {!analogs.length
        ? <p className="sim-facts" role={note?.startsWith('Loading') ? 'status' : 'alert'}>{note ?? 'No past storm came close enough to this track to compare: the score uses this storm’s own wind and duration only.'}</p>
        : (
          <ol className="sim-used__list">
            {analogs.map((a) => {
              const s = a.similarity;
              const reached = a.regions_within_100km.map((c) => regionNames.get(c) ?? c);
              return (
                <li key={a.sid} className={compareSid === a.sid ? 'is-shown' : undefined}>
                  <div className="sim-used__head">
                    <strong>{stormTitle({ ...a })} <small>{a.season}</small></strong>
                    <span className="sim-used__score" title={`Path ${s.path} · speed ${s.speed} · intensity ${s.intensity}`}>{s.score.toFixed(0)}% similar</span>
                  </div>
                  <small>Path {s.path.toFixed(0)} · speed {s.speed.toFixed(0)} · intensity {s.intensity.toFixed(0)} · {s.track_distance_km} km apart · near land {a.near_land_wind_kph ?? '—'} km/h · land outcome {a.land_outcome.toFixed(0)}</small>
                  <small>Reached: {reached.length ? `${reached.slice(0, 6).join(', ')}${reached.length > 6 ? ` +${reached.length - 6}` : ''}` : 'no region within 100 km'}</small>
                  <span className="sim-used__actions">
                    <button type="button" aria-pressed={compareSid === a.sid} onClick={() => onCompare(compareSid === a.sid ? null : a.sid)}>{compareSid === a.sid ? 'Hide track' : 'Map'}</button>
                    <button type="button" onClick={() => onReplay(a.sid)}>Replay →</button>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      <p className="region-card__note">Matched on path (track distance, heading, regions in common), forward speed and intensity, out of every past storm since 1980 that came within 100 km of a region (NOAA IBTrACS v04r01 via the backend). Each counts in the score by its similarity squared.</p>
    </div>
  );
}

/**
 * Region risk for a replayed PAST storm: the same calculation as a simulated storm (regionRisk.ts),
 * with its past storms matched in the browser (the storm itself left out).
 */
export function PastStormRiskPanel({ storm, risk, analogs, pastNote, regionNames, onRegion, onPlay, compareSid, onCompare, onReplay, onClose }: {
  storm: AnyStorm; risk: RiskMap | null; analogs: SimulationAnalog[]; pastNote: string | null; regionNames: Map<string, string>;
  onRegion: (psgc: string) => void; onPlay: () => void; compareSid: string | null; onCompare: (sid: string | null) => void; onReplay: (sid: string) => void; onClose: () => void;
}) {
  const title = `${stormTitle(storm)} ${storm.season}`;
  return (
    <aside className="region-card sim-panel" role="dialog" aria-modal="false" aria-labelledby="past-risk-title">
      <header className="region-card__head">
        <div>
          <p className="region-card__eyebrow">Past storm replay · <SimTag kind="hist" /></p>
          <h2 id="past-risk-title">{title}</h2>
        </div>
        <button type="button" className="region-card__close" onClick={onClose} aria-label="Hide the region risk panel">
          <svg width="18" height="18" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </header>
      <p className="sim-facts">The track and winds are recorded observations. The region risk below is calculated in your browser with the same rule as a custom storm: as if this storm were coming again.</p>
      <RegionRisk risk={risk} regionNames={regionNames} onRegion={onRegion} onPlay={onPlay} name={title} analogs={analogs} pastNote={pastNote}
        compareSid={compareSid} onCompare={onCompare} onReplay={onReplay} kind="hist" />
    </aside>
  );
}

/**
 * Exposure tab: the regions in reach of the simulated storm, each with its backend priority class and
 * score as they are (the decision-support link: where a strong simulated hit meets a high-priority
 * region), its exposure level, simulated wind and simulated rainfall. Sorted by exposure, then class.
 */
function Exposure({ view, onRegion }: { view: SimView; onRegion: (psgc: string) => void }) {
  const near = view.regions.filter((r) => r.within_100km);
  const rank = (r: SimView['regions'][number]) => (r.crossed ? 0 : r.within_100km ? 1 : 2);
  const rows = [...view.regions].sort((a, b) => rank(a) - rank(b) || CLASS_ORDER.indexOf(a.priority_classification) - CLASS_ORDER.indexOf(b.priority_classification)
    || (b.priority_score ?? -1) - (a.priority_score ?? -1));
  const counts = CLASS_ORDER.map((c) => [c, near.filter((r) => r.priority_classification === c).length] as const).filter(([, n]) => n);
  const hot = near.filter((r) => r.priority_classification === 'High Priority');
  return (
    <section id="sim-pane-exposure" role="tabpanel" aria-labelledby="sim-tab-exposure" className="sim-pane">
      <div className="sim-exposure__sum">
        <span className="region-stat__label">Regions within 100 km, by backend priority class <span className="sim-tag sim-tag--model">Backend model</span></span>
        <ul className="map-key__classes">
          {counts.length ? counts.map(([c, n]) => <li key={c}><i style={{ background: CLASS_STYLE[c].color }} aria-hidden="true" />{CLASS_STYLE[c].short}<b>{n}</b></li>)
            : <li>None: the centre stays more than 100 km from every region</li>}
        </ul>
        {hot.length > 0 && <p className="sim-exposure__alert"><strong>{hot.map((r) => r.region_short).join(', ')}</strong> {hot.length === 1 ? 'is' : 'are'} High Priority in the backend model and within 100 km of this simulated track.</p>}
      </div>
      <ul className="sim-regions sim-regions--exposure">
        {rows.map((r) => (
          <li key={r.region_psgc}>
            <button type="button" onClick={() => onRegion(r.region_psgc)}>
              <i style={{ background: CLASS_STYLE[r.priority_classification].color }} aria-hidden="true" />
              <span className="sim-regions__name">{r.region_short}<small>priority {fmtScore(r.priority_score)} · {CLASS_STYLE[r.priority_classification].short}</small></span>
              <span className={`sim-level sim-level--${r.crossed ? 'hit' : r.within_100km ? 'near' : 'cone'}`}>{r.exposure_level}</span>
              <span className="sim-rain" style={{ '--rain': r.rain_level ? RAIN_COLORS[r.rain_level] : 'transparent' } as React.CSSProperties}
                title={`Simulated rain: up to ${r.rain_max_mm_h} mm/h, about ${r.rain_total_mm} mm in total`}>
                {r.rain_level ? RAIN_LABEL[r.rain_level] : 'No rain'}<small>{r.rain_total_mm} mm</small>
              </span>
              <span className="sim-regions__when">{r.hours_after_t0 != null ? rel(r.hours_after_t0) : `${r.min_distance_km} km`}<small>{r.max_center_wind_kph != null ? `${r.max_center_wind_kph} km/h` : ''}</small></span>
            </button>
          </li>
        ))}
      </ul>
      <p className="region-card__note">Priority score and class: the backend model's results for each region, shown as they are; the simulation does not change them. Direct hit: the forecast centre crosses the region. Within 100 km: the backend's storm-exposure rule. In forecast cone: the centre could pass this way if the track shifts. Rain (simulated, R-CLIPER): peak rate at the region's point nearest the centre and the total from T0; light &lt; 2.5, moderate 2.5–7.5, heavy 7.5–15, extreme ≥ 15 mm/h. Time: when the centre first comes within 100 km, relative to T0.</p>
    </section>
  );
}

function Arrow({ deg }: { deg: number }) {
  return (
    <svg className="sim-arrow" width="12" height="12" viewBox="0 0 12 12" aria-label={`heading ${ARROWS[Math.round(deg / 45) % 8]}`} style={{ transform: `rotate(${deg}deg)` }}>
      <path d="M6 1 10 10 6 8 2 10z" fill="currentColor" />
    </svg>
  );
}

/** Storm intensity indicator: the PAGASA classes as a scale, the current (playback) wind as a marker, the forecast peak as a tick. */
function IntensityScale({ wind, category, peak }: { wind: number | null; category: string | null; peak: number }) {
  return (
    <div className="sim-scale" aria-label={`Intensity now ${wind ?? '—'} km/h${category ? `, ${category}` : ''}; forecast peak ${peak} km/h`} role="img">
      <div className="sim-scale__bar">
        {SCALE.map(([code, lo], i) => {
          const hi = SCALE[i + 1]?.[1] ?? SCALE_MAX;
          return <span key={code} style={{ left: `${(lo / SCALE_MAX) * 100}%`, width: `${((hi - lo) / SCALE_MAX) * 100}%`, background: CATEGORY_COLOR[code] }}><em>{code}</em></span>;
        })}
        <i className="sim-scale__peak" style={{ left: `${Math.min(100, (peak / SCALE_MAX) * 100)}%` }} title="Forecast peak" />
        {wind != null && <b className="sim-scale__now" style={{ left: `${Math.min(100, (wind / SCALE_MAX) * 100)}%` }} />}
      </div>
      <div className="sim-scale__legend"><span>Now (playback): <b>{wind ?? '—'} km/h</b></span><span>▲ forecast peak {peak} km/h</span></div>
    </div>
  );
}

function Analog({ a, rank, regionNames, land, sim, shown, onCompare, onReplay }: {
  a: SimulationAnalog; rank: number; regionNames: Map<string, string>; land: string; sim: SimView;
  shown: boolean; onCompare: () => void; onReplay: () => void;
}) {
  const sm = a.similarity;
  const crossed = new Set(a.crossed_regions);
  const d = a.impacts?.dromic, rc = a.impacts?.redcross510;
  return (
    <li className={`sim-analog${shown ? ' is-shown' : ''}`}>
      <div className="sim-analog__head">
        <TrackThumb sid={a.sid} land={land} sim={sim} />
        <div className="sim-analog__title">
          <span className="sim-analog__rank">#{rank} · <SimTag kind="hist" /></span>
          <strong>{stormTitle({ ...a })}</strong>
          <small>{fmtDay(a.start)}{a.used_in_score ? ' · used in the score' : ''}</small>
        </div>
        <div className="sim-analog__sim" title="Weighted similarity of track (50%), forward speed (20%) and intensity (30%); 100% = identical. Not a probability.">
          <b>{sm.score.toFixed(0)}%</b><small>match</small>
        </div>
      </div>
      <div className="sim-analog__parts">
        <span>Path <b>{sm.path.toFixed(0)}%</b></span><span>Speed <b>{sm.speed.toFixed(0)}%</b></span><span>Intensity <b>{sm.intensity.toFixed(0)}%</b></span>
      </div>
      <dl className="sim-analog__facts">
        <div><dt>Max intensity</dt><dd>{a.peak_category ?? '—'} {a.peak_wind_kph ?? '—'} km/h</dd></div>
        <div><dt>Near land</dt><dd>{a.near_land_wind_kph ?? '—'} km/h</dd></div>
        <div><dt>Forward speed</dt><dd>{a.forward_speed_kph ?? '—'} km/h</dd></div>
        <div><dt>48 h before land</dt><dd>{a.intensity_change_48h_kph == null ? '—' : `${a.intensity_change_48h_kph > 0 ? '+' : ''}${a.intensity_change_48h_kph} km/h`}</dd></div>
      </dl>
      <p className="sim-analog__areas"><span>Areas within 100 km:</span> {a.regions_within_100km.map((r, i) => (
        <span key={r}>{i ? ', ' : ''}{crossed.has(r) ? <b>{regionNames.get(r) ?? r}</b> : regionNames.get(r) ?? r}</span>
      ))} <small>(bold: centre crossed)</small></p>
      <div className="sim-analog__impacts">
        {d || rc ? (
          <ul>
            {d && <li>DROMIC: <b>{fmtNum(d.affected_persons)}</b> people affected, {fmtNum(d.displaced_persons)} displaced, {fmtNum(d.houses_totally_damaged)} houses destroyed and {fmtNum(d.houses_partially_damaged)} damaged ({d.regions} regions)</li>}
            {rc && <li>Red Cross 510: {rc.municipalities} municipalities{rc.max_rain_total_mm != null && <>, up to <b>{rc.max_rain_total_mm} mm</b> of rain</>}{rc.max_wind_ms != null && <>, winds up to {rc.max_wind_ms} m/s</>}{rc.mean_houses_destroyed_pct != null && <>, {rc.mean_houses_destroyed_pct}% of houses destroyed on average where reported ({rc.municipalities_with_reported_damage} municipalities)</>}</li>}
          </ul>
        ) : <p>No recorded impact data in the backend for this storm (DROMIC covers 2020 onwards; Red Cross 510 covers 39 storms).</p>}
      </div>
      <details className="sim-analog__why">
        <summary>Why it is similar</summary>
        <ul>{a.why_similar.map((w) => <li key={w}>{w}</li>)}</ul>
      </details>
      <div className="sim-analog__actions">
        <button type="button" aria-pressed={shown} onClick={onCompare}><i style={{ background: COMPARE_COLOR }} aria-hidden="true" />{shown ? 'Hide track' : 'Map'}</button>
        <button type="button" onClick={onReplay}>Replay this storm →</button>
      </div>
    </li>
  );
}

/* ---------- small track maps ---------- */
const BOX = { x0: 113, x1: 133, y0: 4, y1: 22 };
const W = 96, H = 86;
const px = (lon: number, lat: number) => [((lon - BOX.x0) / (BOX.x1 - BOX.x0)) * W, ((BOX.y1 - lat) / (BOX.y1 - BOX.y0)) * H] as const;
const line = (lon: number[], lat: number[]) => lon.map((x, i) => px(x, lat[i])).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

/** The islands as one path at thumbnail size: points closer than ~0.6 px are dropped, tiny islands skipped. */
function useLandOutline(geo: RegionsResponse | undefined) {
  return useMemo(() => {
    if (!geo) return '';
    let d = '';
    for (const f of geo.features) {
      const g = f.geometry as unknown as { type: string; coordinates: number[][][] | number[][][][] };
      const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as number[][][][];
      for (const poly of polys) {
        const ring = poly[0];
        let lx = -99, ly = -99, out = '', n = 0;
        let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
        for (const [lon, lat] of ring) {
          const [x, y] = px(lon, lat);
          if (Math.abs(x - lx) + Math.abs(y - ly) < 0.6) continue;
          out += `${n ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; n++; lx = x; ly = y;
          minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
        }
        if (n >= 3 && (maxx - minx) + (maxy - miny) > 1.2) d += `${out}Z`;
      }
    }
    return d;
  }, [geo]);
}

function TrackThumb({ sid, land, sim }: { sid: string; land: string; sim: SimView }) {
  const r = useStorm(sid);
  const past = r.data && r.data.sid === sid ? line(r.data.lon, r.data.lat) : '';
  const fc = sim.storm.lon.map((_, i) => i).filter((i) => i >= sim.t0_index);
  return (
    <svg className="sim-thumb" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Past track (violet) and the simulated forecast track (white) over the Philippines">
      <clipPath id={`clip-${sid}`}><rect width={W} height={H} rx="8" /></clipPath>
      <g clipPath={`url(#clip-${sid})`}>
        <rect width={W} height={H} className="sim-thumb__sea" />
        <path d={land} className="sim-thumb__land" />
        <path d={line(fc.map((i) => sim.storm.lon[i]), fc.map((i) => sim.storm.lat[i]))} className="sim-thumb__sim" />
        {past && <path d={past} className="sim-thumb__past" style={{ stroke: COMPARE_COLOR }} />}
      </g>
    </svg>
  );
}

/**
 * Act: who must act, on what, and by when, for each region within 100 km, at the playback time.
 * Patterned on forecast-based early action protocols: stages counted back from impact (72/48/24/12 h),
 * each with its actions and lead agencies, marked open now, next, later or closed. Windows that
 * were already due before the advisory (T0) are called out, because their actions must be squeezed
 * into the time left. The stages and conditions come from the backend; only the clock is applied here.
 */
function Act({ view, guide, nowHour, onRegion, onScrub, risk }: { view: SimView; guide: Guide; nowHour: number; onRegion: (psgc: string) => void; onScrub: (h: number) => void; risk: RiskMap | null }) {
  const plans = useMemo(() => stormPlan(guide, view.regions, nowHour), [guide, view.regions, nowHour]);
  const coming = plans.filter((p) => p.impact > nowHour);
  const lead = coming[0];
  const openNow = lead?.windows.find((w) => w.status === 'now');
  const late = plans.filter((p) => p.lateAtT0 > 0);
  const cone = view.regions.filter((r) => !r.within_100km && r.in_cone);
  // the map's Region risk, once the storm is played (grey until then)
  const top = risk ? [...risk.values()].filter((r) => r.score >= 20).sort((x, y) => y.score - x.score).slice(0, 3) : [];
  const short = new Map(view.regions.map((r) => [r.region_psgc, r.region_short]));
  const sid = view.custom ? CUSTOM_ID : view.storm.sid;
  return (
    <section id="sim-pane-act" role="tabpanel" aria-labelledby="sim-tab-act" className="sim-pane ds-storm">
      {plans.length === 0 ? <p className="sim-facts">No region is within 100 km of this track, so no action window opens. {cone.length > 0 && <>Keep {cone.map((r) => r.region_short).join(', ')} (in the forecast cone) on alert.</>}</p> : (
        // one card, read top to bottom: what is next, what to do now, who is hit hardest, the full plan
        <div className="ds-decide" role="status" aria-live="polite">
          <span className="ds-decide__k">{nowHour < 0 ? `${fmtLead(-nowHour)} before the advisory` : nowHour < 0.5 ? 'At the advisory' : `${Math.round(nowHour)} h after the advisory`}</span>
          {lead ? <>
            <p className="ds-decide__next">Next: <strong>{lead.region.region_short}</strong> in <strong>{fmtLead(lead.impact - nowHour)}</strong></p>
            {openNow && <ul className="ds-decide__do">{openNow.actions.slice(0, 3).map((a) => <li key={a.id}>{a.title}</li>)}</ul>}
            {!openNow && <p className="ds-decide__sub">Its next window opens in {fmtLead((lead.windows.find((w) => w.due > nowHour)?.due ?? lead.impact) - nowHour)}.</p>}
          </> : <p className="ds-decide__next">Every region in reach has been reached. Move to response: rescue, relief and damage assessment.</p>}
          {late.length > 0 && nowHour <= 0.5 && <p className="ds-decide__warn">Short warning: {late.length} region{late.length === 1 ? '' : 's'} already past {late.length === 1 ? 'its' : 'their'} first deadline{late.length === 1 ? '' : 's'}.</p>}
          {top.length > 0 && (
            <p className="ds-decide__sub">Most at risk: {top.map((r, k) => <span key={r.psgc} className="ds-decide__hit"><i style={{ background: r.color }} aria-hidden="true" />{k + 1}. {short.get(r.psgc) ?? r.psgc}</span>)}</p>
          )}
          <a className="ds-decide__cta" href={href({ page: 'plan', storm: sid })}>Open the full plan for this storm</a>
        </div>
      )}
      {plans.length > 0 && <h3 className="ds-storm__h">By region, in order of arrival</h3>}
      {plans.map((p, k) => <ActRegion key={p.region.region_psgc} p={p} risk={risk?.get(p.region.region_psgc) ?? null} guide={guide} nowHour={nowHour} open={k === 0 || p === lead} onRegion={onRegion} onScrub={onScrub} />)}
      <p className="sim-facts">Deadlines count back from when the storm centre first comes within 100 km of each region. Tap a deadline to move the storm there. Advisory only: follow PAGASA and your local disaster office.</p>
    </section>
  );
}

function ActRegion({ p, risk, guide, nowHour, open, onRegion, onScrub }: { p: RegionPlan; risk: RegionRiskT | null; guide: Guide; nowHour: number; open: boolean; onRegion: (psgc: string) => void; onScrub: (h: number) => void }) {
  const r = p.region, g = p.guide;
  const cls = g?.priority_classification;
  const reached = p.impact <= nowHour;
  const tags = [r.crossed ? 'Direct hit' : 'Within 100 km', r.rain_level ? `${RAIN_LABEL[r.rain_level]} rain` : null, risk ? `${risk.level} risk` : null].filter(Boolean).join(' · ');
  return (
    <details className="ds-storm__region" open={open}>
      <summary>
        <i className="ds-storm__dot" style={{ background: risk?.color ?? NEUTRAL_COLOR }} aria-hidden="true" title={cls ? `${cls} between storms` : undefined} />
        <span className="ds-storm__name">{r.region_short}<small>{tags}</small></span>
        <span className="ds-storm__eta">{reached ? 'Reached' : `in ${fmtLead(p.impact - nowHour)}`}<small>{rel(p.impact)}</small></span>
      </summary>
      {g && <p className="sim-facts" style={{ margin: '8px 0 0' }}>Planning: {fmtCount(g.planning.households_weak_housing)} households in weak housing · {fmtCount(g.planning.poor_families)} poor families · {g.tier.label.toLowerCase()} between storms.</p>}
      <ol className="ds-windows">
        {p.windows.map((w) => (
          <li key={w.stage.id} className={`ds-window ds-window--${w.status}`}>
            <button type="button" className="ds-window__when" onClick={() => onScrub(Math.max(w.due, 0))} title="Move the storm to this time">
              {w.stage.label.replace(' before impact', '')}<b>{w.status === 'now' ? 'Open now' : w.status === 'next' ? `in ${fmtLead(w.due - nowHour)}` : w.status === 'later' ? `in ${fmtLead(w.due - nowHour)}` : w.due < 0 ? 'Before T0' : 'Closed'}</b>
            </button>
            <ul>{w.actions.map((a) => <li key={a.id}><span>{a.title}</span><AgencyTags ids={a.agencies} guide={guide} /></li>)}</ul>
          </li>
        ))}
      </ol>
      <button type="button" className="storm-bar__link" onClick={() => onRegion(r.region_psgc)}>Open {r.region_short}</button>
    </details>
  );
}
