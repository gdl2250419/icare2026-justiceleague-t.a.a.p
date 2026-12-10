/**
 * Executive summary as a decision brief: one screen, and one landscape A4 page when printed.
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
import { CLASS_ORDER, CLASS_STYLE, fmtDate, fmtPhp, fmtScore, useModel } from '../api/model';
import { RegionMap } from '../components/RegionMap';
import { BackendState, ClassBadge } from '../components/ui';
import { href, navigate } from '../state/router';
import './summary.css';
import type { RegionsResponse, ValidationReportResponse } from '../api/contract.gen';

export default function Summary() {
  const m = useModel();
  const v = useResource('/api/validation');
  const geo = useResource('/api/regions');
  const d = useDecision();
  const state = combine({ ...m, stale: m.stale }, v, geo, d);
  return (
    <BackendState {...state} onRetry={state.retry} height={600}>
      {() => <Sheet m={m} v={v.data!.data} geo={geo.data!} g={d.data!} />}
    </BackendState>
  );
}

function Sheet({ m, v, geo, g }: { m: ReturnType<typeof useModel>; v: ValidationReportResponse['data']; geo: RegionsResponse; g: Guide }) {
  const counts = CLASS_ORDER.map((c) => [c, m.regions.filter((r) => r.priority.priority_classification === c)] as const).filter(([, l]) => l.length);
  const lastYear = Math.max(...m.regions.flatMap((r) => r.funding.map((f) => f.fiscal_year)));
  const latest = (psgc: string) => m.regions.find((r) => r.psgc === psgc)?.funding.find((f) => f.fiscal_year === lastYear);
  const flagged = m.regions.filter((r) => latest(r.psgc)?.relatively_low_funded_high_priority);
  const high = m.regions.filter((r) => r.priority.priority_classification === 'High Priority');
  return (
    <div className="summary-sheet" style={{ display: 'grid', gap: 'var(--s4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <span className="eyebrow">Decision brief · model {m.header?.model} · computed {fmtDate(m.header?.at)}</span>
          <h1 style={{ marginTop: 6 }}>{m.methodology?.model_name}</h1>
        </div>
        <button className="btn btn--primary no-print" onClick={() => window.print()}>Export as PDF</button>
      </div>

      <section className="takeaway" aria-label="Key takeaway">
        <span className="eyebrow">Key takeaway</span>
        <p className="takeaway__text">
          {high.length ? <>{high.length} of {m.regions.length} regions are High Priority for typhoon preparedness: {high.map((r) => r.priority.region_short).join(', ')}.</> : <>No region is High Priority in this run.</>}
          {' '}{flagged.length ? <>{flagged.map((r) => r.priority.region_short).join(', ')} {flagged.length === 1 ? 'is' : 'are'} also in the lowest third for LGU disaster funds per family (FY {lastYear}).</> : <>None of them is in the lowest third for LGU disaster funds per family in FY {lastYear}.</>}
        </p>
        <div className="takeaway__meta">{counts.map(([c, l]) => <span key={c}><ClassBadge value={c} short /> {l.length}</span>)}</div>
      </section>

      <Decisions g={g} />

      {/* Ranking and map side by side on wide screens, top-aligned so neither card stretches to the
          other's height. On narrow screens the map becomes a compact overview with its key beside it,
          above the list (Proximity: the key sits next to what it explains; Common Region: one card each). */}
      <div className="sum-grid">
        <section className="card sum-rank" aria-labelledby="s-rank">
          <div className="sum-head">
            <h2 id="s-rank">Regional ranking</h2>
            <span className="small muted">Score 0–100 · funds per family, FY {lastYear}</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th className="num">#</th><th>Region</th><th>Priority score</th><th className="num">Funds / family</th><th>Notes</th></tr></thead>
              <tbody>
                {m.regions.map((r) => {
                  const f = latest(r.psgc), p = r.priority, st = CLASS_STYLE[p.priority_classification];
                  return (
                    <tr key={r.psgc} onClick={() => navigate({ page: 'area', id: r.psgc })}>
                      <td className="num muted">{p.priority_rank ?? '–'}</td>
                      <td><a href={href({ page: 'area', id: r.psgc })} className="sum-region">{p.region_short}</a></td>
                      <td>
                        {/* bar length = score, colour = class, and the class is also written out (never colour alone) */}
                        <span className="sum-score">
                          <span className="sum-bar" aria-hidden="true"><b style={{ width: `${p.priority_score ?? 0}%`, background: st.color }} /></span>
                          <span className="num"><strong>{fmtScore(p.priority_score)}</strong></span>
                          <span className="sum-class"><i style={{ background: st.color }} />{st.short}</span>
                        </span>
                      </td>
                      <td className="num">{fmtPhp(f?.funding_per_family_php)}{f?.relatively_low_funded && <span className="sum-low" title="Lowest third of regions that year"> ▼</span>}</td>
                      <td className="sum-notes">
                        {p.calculation_status === 'provisional' && <span>provisional</span>}
                        {p.method_sensitive && <span>rank ±{p.largest_rank_shift}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: 8 }}>▼ lowest third of regions that year. Rank ± = how far the rank moves under other methods.</p>
        </section>
        <section className="card sum-map" aria-labelledby="s-map">
          <h2 id="s-map">Where</h2>
          <div className="sum-map__body">
            <div className="sum-map__svg"><RegionMap geo={geo} regions={m.regions} height={340} onPick={(id) => navigate({ page: 'area', id })} /></div>
            <ul className="sum-key">
              {counts.map(([c, l]) => (
                <li key={c}><i style={{ background: CLASS_STYLE[c].color }} /><span>{CLASS_STYLE[c].short}</span><b>{l.length}</b></li>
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
function Decisions({ g }: { g: Guide }) {
  const [audience, setAudience] = useState('Regional DRRM council');
  const [review, setReview] = useState('');
  const first = g.regions.filter((r) => r.tier.id === 'act-first');
  const watch = g.regions.filter((r) => r.vulnerability_watch);
  const gaps = g.regions.filter((r) => r.funding.gap_flag);
  // the largest rank shift of the act-first regions across the tested model versions
  const shifts = first.map((r) => r.confidence.largest_rank_shift).filter((x): x is number => x != null);
  const shift = shifts.length ? Math.max(...shifts) : null;
  const rows: { what: React.ReactNode; where: string; lead: string[]; why: React.ReactNode }[] = [
    { what: 'Pilot pre-disaster risk assessments and early action plans', where: first.map((r) => r.region_short).join(', '), lead: ['OCD', 'LGU'],
      why: <>{shift != null ? `Rank moves at most ${shift} place${shift === 1 ? '' : 's'} across ${first[0]?.confidence.variants} tested versions of the model. ` : ''}{first.map((r) => <ConfidenceTag key={r.region_psgc} c={r.confidence} />)}</> },
    ...sameActions(first),
    ...(watch.length ? [{ what: 'Keep anticipatory cash aid and shelter plans ready', where: watch.map((r) => r.region_short).join(', '), lead: ['DSWD', 'LGU'],
      why: <>Lower priority overall, but vulnerability is among the highest of all regions</> }] : []),
    ...(gaps.length ? [{ what: 'Draft early action plans funded from the LDRRMF', where: gaps.map((r) => r.region_short).join(', '), lead: ['LGU', 'DILG', 'BLGF'],
      why: <>Funds per family in the lowest third, FY {gaps[0].funding.fiscal_year}, while priority is moderate or high</> }] : []),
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
