/**
 * Executive summary as a decision brief for the active simulated storm (storm bar,
 * sim/activeStorm.ts): one screen, and one landscape A4 page when printed. Regions, decisions, the
 * ranking and the map all follow the storm's risk to each region (the map's Region risk).
 * Funds per family stay as the backend reports them (they do not depend on the storm).
 * It opens with the decisions requested of a council (from the backend's decision guidance,
 * risk/decision.py): what to approve, where, who leads, and how sure the ranking is, with a
 * prepared-for line, a review date and approve / revise boxes to mark on paper. The ranking and map
 * follow as the evidence.
 * Every sentence and number is read from the backend (priority, funding, methodology, validation):
 * the class counts, the ranked list, the High-Priority-and-low-funded flag, and the limitations.
 * "Export PDF" uses the browser's print-to-PDF, so it works offline and adds no dependency.
 */
import { combine, useDecision, useResource } from '../api/client';
import { useState } from 'react';
import type { Guide } from '../api/decision';
import { AgencyTags, ConfidenceTag } from '../components/decision';
import { CLASS_STYLE, fmtDate, fmtPhp, fmtScore, useModel } from '../api/model';
import { RegionMap } from '../components/RegionMap';
import { BackendState } from '../components/ui';
import { href, navigate } from '../state/router';
import { fmtLead, tierFor } from '../api/decision';
import { RISK_LEVELS } from '../sim/regionRisk';
import { useStormRisk, type StormRisk } from '../sim/useStormRisk';
import { CUSTOM_ID } from '../sim/customStorm';
import { Empty } from '../components/ui';
import './summary.css';
import type { RegionsResponse, ValidationReportResponse } from '../api/contract.gen';

export default function Summary() {
  const m = useModel();
  const v = useResource('/api/validation');
  const geo = useResource('/api/regions');
  const d = useDecision();
  const s = useStormRisk();
  const state = combine({ ...m, stale: m.stale }, v, geo, d);
  if (s.status === 'none') return <Empty>No custom storm has been plotted in this browser yet. <a href={href({ page: 'home', storm: CUSTOM_ID })}>Plot one on the map</a>, or pick Amihan or Bagwis above.</Empty>;
  const ready = state.status === 'ready' && s.status === 'ready';
  return (
    <BackendState {...state} status={ready ? 'ready' : state.status === 'error' || s.status === 'error' ? 'error' : 'loading'} error={state.error ?? s.error} onRetry={() => { state.retry(); s.retry(); }} height={600}>
      {() => <Sheet m={m} v={v.data!.data} geo={geo.data!} g={d.data!} s={s} />}
    </BackendState>
  );
}

function Sheet({ m, v, geo, g, s }: { m: ReturnType<typeof useModel>; v: ValidationReportResponse['data']; geo: RegionsResponse; g: Guide; s: StormRisk }) {
  const levels = RISK_LEVELS.map((l) => ({ ...l, n: s.ranked.filter((r) => r.level === l.level).length }));
  const short = (id: string) => m.regions.find((r) => r.psgc === id)?.priority.region_short ?? id;
  const paint = new Map(s.ranked.map((r) => [r.psgc, { color: r.color, label: `${r.level} risk, ${r.score.toFixed(0)} of 100` }]));
  const first = s.ranked.filter((r) => tierFor(g, r.score).id === 'act-now');
  const hits = (s.view?.regions ?? []).filter((r) => r.hours_after_t0 != null).sort((a, b) => a.hours_after_t0! - b.hours_after_t0!);
  const Name = s.name.charAt(0).toUpperCase() + s.name.slice(1);
  const lastYear = Math.max(...m.regions.flatMap((r) => r.funding.map((f) => f.fiscal_year)));
  const latest = (psgc: string) => m.regions.find((r) => r.psgc === psgc)?.funding.find((f) => f.fiscal_year === lastYear);
  // regions this storm puts at high risk whose LGUs are also in the lowest third for funds per family
  const flagged = first.filter((r) => latest(r.psgc)?.relatively_low_funded);
  return (
    <div className="summary-sheet" style={{ display: 'grid', gap: 'var(--s4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <span className="eyebrow">Decision brief · simulated storm, not a PAGASA forecast · model {m.header?.model}, computed {fmtDate(m.header?.at)}</span>
          <h1 style={{ marginTop: 6 }}>Preparing for {s.name}</h1>
        </div>
        <button className="btn btn--primary no-print" onClick={() => window.print()}>Export as PDF</button>
      </div>

      <section className="takeaway" aria-label="Key takeaway">
        <span className="eyebrow">Key takeaway</span>
        <p className="takeaway__text">
          {first.length ? <>{Name} puts {first.length} of {s.ranked.length} regions at high risk: <strong>{first.map((r) => short(r.psgc)).join(', ')}</strong>. Act there first.</> : <>{Name} puts no region at high risk. Most at risk: {short(s.ranked[0].psgc)} ({s.ranked[0].level.toLowerCase()}).</>}
          {hits[0] && <> First impact: {short(hits[0].region_psgc)} in {fmtLead(hits[0].hours_after_t0!)}.</>}
          {first.length > 0 && <> {flagged.length ? <>{flagged.map((r) => short(r.psgc)).join(', ')} {flagged.length === 1 ? 'is' : 'are'} also in the lowest third for LGU disaster funds per family (FY {lastYear}).</> : <>None of them is in the lowest third for LGU disaster funds per family in FY {lastYear}.</>}</>}
        </p>
        <div className="takeaway__meta">{levels.filter((l) => l.n).map((l) => <span key={l.level}><span className="risk-badge" style={{ background: l.color }}>{l.level}</span> {l.n}</span>)}</div>
      </section>

      <Decisions g={g} s={s} lastYear={lastYear} latest={latest} />

      {/* Ranking and map side by side on wide screens, top-aligned so neither card stretches to the
          other's height. On narrow screens the map becomes a compact overview with its key beside it,
          above the list (Proximity: the key sits next to what it explains; Common Region: one card each). */}
      <div className="sum-grid">
        <section className="card sum-rank" aria-labelledby="s-rank">
          <div className="sum-head">
            <h2 id="s-rank">Who is at most risk from {s.name}</h2>
            <span className="small muted">Storm risk 0–100 · funds per family, FY {lastYear}</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th className="num">#</th><th>Region</th><th>Storm risk</th><th className="num">Funds / family</th><th>Long-run</th></tr></thead>
              <tbody>
                {s.ranked.map((r) => {
                  const f = latest(r.psgc), p = m.regions.find((x) => x.psgc === r.psgc)?.priority;
                  return (
                    <tr key={r.psgc} onClick={() => navigate({ page: 'area', id: r.psgc })}>
                      <td className="num muted">{r.rank}</td>
                      <td><a href={href({ page: 'area', id: r.psgc })} className="sum-region">{short(r.psgc)}</a></td>
                      <td>
                        {/* bar length = score, colour = level, and the level is also written out (never colour alone) */}
                        <span className="sum-score">
                          <span className="sum-bar" aria-hidden="true"><b style={{ width: `${r.score}%`, background: r.color }} /></span>
                          <span className="num"><strong>{fmtScore(r.score)}</strong></span>
                          <span className="sum-class"><i style={{ background: r.color }} />{r.level}</span>
                        </span>
                      </td>
                      <td className="num">{fmtPhp(f?.funding_per_family_php)}{f?.relatively_low_funded && <span className="sum-low" title="Lowest third of regions that year"> ▼</span>}</td>
                      <td className="sum-notes">{p?.priority_rank != null && <span>#{p.priority_rank} {p.priority_classification && CLASS_STYLE[p.priority_classification].short.toLowerCase()}</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>▼ lowest third of regions that year. Long-run = the model's 2006–2025 priority rank, for context.</p>
        </section>
        <section className="card sum-map" aria-labelledby="s-map">
          <h2 id="s-map">Where</h2>
          <div className="sum-map__body">
            <div className="sum-map__svg"><RegionMap geo={geo} regions={m.regions} paint={paint} height={340} onPick={(id) => navigate({ page: 'area', id })} /></div>
            <ul className="sum-key">
              {levels.map((l) => (
                <li key={l.level}><i style={{ background: l.color }} /><span>{l.level}</span><b>{l.n}</b></li>
              ))}
              <li className="small muted sum-key__hint">Tap a region to open its profile.</li>
            </ul>
          </div>
        </section>
      </div>

      <section className="card" aria-labelledby="s-lim">
        <h2 id="s-lim" style={{ marginBottom: 6 }}>Read with these limits</h2>
        <ul className="small" style={{ columns: 2, margin: 0 }}>{v.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>
    </div>
  );
}

/**
 * The decisions requested of a council, in the order a briefing would put them: where to act first,
 * what to do there and who leads, where to keep watch, and where money lags risk. Each row ends with
 * approve / revise boxes for the printed copy (the screen keeps nothing).
 */
function Decisions({ g, s, lastYear, latest }: { g: Guide; s: StormRisk; lastYear: number; latest: (psgc: string) => { relatively_low_funded: boolean | null } | undefined }) {
  const [audience, setAudience] = useState('Regional DRRM council');
  const [review, setReview] = useState('');
  const byCode = new Map(g.regions.map((r) => [r.region_psgc, r]));
  const at = (tier: string) => s.ranked.filter((r) => tierFor(g, r.score).id === tier).map((r) => byCode.get(r.psgc)).filter((r): r is Guide['regions'][number] => !!r);
  const first = at('act-now');
  // regions with moderate risk from this storm whose people are among the most vulnerable
  const watch = at('prepare').filter((r) => r.vulnerability_watch);
  // regions this storm reaches (high or moderate) whose LGU funds per family are in the lowest third
  const gaps = [...first, ...at('prepare')].filter((r) => latest(r.region_psgc)?.relatively_low_funded);
  // the largest rank shift of the act-first regions across the tested model versions
  const shifts = first.map((r) => r.confidence.largest_rank_shift).filter((x): x is number => x != null);
  const shift = shifts.length ? Math.max(...shifts) : null;
  const rows: { what: React.ReactNode; where: string; lead: string[]; why: React.ReactNode }[] = [
    ...(first.length ? [{ what: `Activate early action for ${s.name}: pre-position relief, ready evacuation and teams`, where: first.map((r) => r.region_short).join(', '), lead: ['OCD', 'LGU'],
      why: <>High or very high risk from this storm{shift != null ? `; long-run rank moves at most ${shift} place${shift === 1 ? '' : 's'} across ${first[0]?.confidence.variants} tested versions of the model` : ''}. {first.map((r) => <ConfidenceTag key={r.region_psgc} c={r.confidence} />)}</> }] : []),
    ...sameActions(first),
    ...(at('prepare').length ? [{ what: 'Prepare: pre-position relief, ready evacuation centres and scale up if the track shifts', where: at('prepare').map((r) => r.region_short).join(', '), lead: ['OCD', 'DSWD', 'LGU'],
      why: <>Moderate risk from this storm</> }] : []),
    ...(watch.length ? [{ what: 'Keep anticipatory cash aid and shelter plans ready', where: watch.map((r) => r.region_short).join(', '), lead: ['DSWD', 'LGU'],
      why: <>Moderate risk from this storm, and vulnerability is among the highest of all regions</> }] : []),
    ...(gaps.length ? [{ what: 'Draft early action plans funded from the LDRRMF', where: gaps.map((r) => r.region_short).join(', '), lead: ['LGU', 'DILG', 'BLGF'],
      why: <>In this storm's reach, with funds per family in the lowest third, FY {lastYear}</> }] : []),
  ];
  return (
    <section className="card sum-decide" aria-labelledby="s-decide">
      <div className="sum-head">
        <h2 id="s-decide">Decisions requested</h2>
        <span className="sum-decide__meta">
          <label>For <input value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Prepared for" /></label>
          <label>Review by <input type="date" value={review} onChange={(e) => setReview(e.target.value)} aria-label="Review date" /></label>
        </span>
      </div>
      <table className="sum-decide__table">
        <thead><tr><th className="num">#</th><th>Recommended action and why</th><th>Where</th><th>Lead</th><th className="sum-decide__mark">Decision</th></tr></thead>
        <tbody>
          {rows.map((x, i) => (
            <tr key={i}>
              <td className="num muted">{i + 1}</td>
              <td><strong>{x.what}</strong><div className="sum-decide__why">{x.why}</div></td>
              <td>{x.where}</td>
              <td><AgencyTags ids={x.lead} guide={g} /></td>
              <td className="sum-decide__mark"><span aria-hidden="true">☐ Approve ☐ Revise</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted" style={{ marginTop: 8 }}>{g.disclaimer}</p>
    </section>
  );
}

/**
 * The act-first regions' first two actions, one row per action (not per region): when two regions
 * share an action it is one decision, so it is listed once with both regions. Family counts in the
 * titles are added up.
 */
function sameActions(first: Guide['regions']) {
  const by = new Map<string, { titles: string[]; where: string[]; lead: string[]; basis: string; scores: number[] }>();
  for (const r of first) for (const a of r.actions.slice(0, 2)) {
    const x = by.get(a.id) ?? { titles: [], where: [], lead: a.agencies, basis: a.basis, scores: [] };
    x.titles.push(a.title); x.where.push(r.region_short);
    if (a.driver_score != null) x.scores.push(Math.round(a.driver_score));
    by.set(a.id, x);
  }
  return [...by.values()].map((x) => {
    const nums = x.titles.map((t) => Number(t.match(/\d[\d,]*/)?.[0].replace(/,/g, '') ?? NaN));
    const title = x.titles.length > 1 && nums.every((n) => !Number.isNaN(n))
      ? x.titles[0].replace(/\d[\d,]*/, nums.reduce((p, n) => p + n, 0).toLocaleString('en-PH'))
      : x.titles[0];
    return { what: title, where: x.where.join(', '), lead: x.lead,
      why: <>{x.basis}; driver score{x.scores.length > 1 ? 's' : ''} {x.scores.join(' and ')} of 100</> };
  });
}
