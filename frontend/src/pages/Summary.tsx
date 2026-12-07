/**
 * Executive summary: one screen, and one landscape A4 page when printed.
 * Every sentence and number is read from the backend (priority, funding, methodology, validation):
 * the class counts, the ranked list, the High-Priority-and-low-funded flag, and the limitations.
 * "Export PDF" uses the browser's print-to-PDF, so it works offline and adds no dependency.
 */
import { combine, useResource } from '../api/client';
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
  const state = combine({ ...m, stale: m.stale }, v, geo);
  return (
    <BackendState {...state} onRetry={state.retry} height={600}>
      {() => <Sheet m={m} v={v.data!.data} geo={geo.data!} />}
    </BackendState>
  );
}

function Sheet({ m, v, geo }: { m: ReturnType<typeof useModel>; v: ValidationReportResponse['data']; geo: RegionsResponse }) {
  const counts = CLASS_ORDER.map((c) => [c, m.regions.filter((r) => r.priority.priority_classification === c)] as const).filter(([, l]) => l.length);
  const lastYear = Math.max(...m.regions.flatMap((r) => r.funding.map((f) => f.fiscal_year)));
  const latest = (psgc: string) => m.regions.find((r) => r.psgc === psgc)?.funding.find((f) => f.fiscal_year === lastYear);
  const flagged = m.regions.filter((r) => latest(r.psgc)?.relatively_low_funded_high_priority);
  const high = m.regions.filter((r) => r.priority.priority_classification === 'High Priority');
  return (
    <div className="summary-sheet" style={{ display: 'grid', gap: 'var(--s4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <span className="eyebrow">Executive summary · model {m.header?.model} · computed {fmtDate(m.header?.at)}</span>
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
