/**
 * Executive summary: one screen, and one landscape A4 page when printed.
 * Every sentence and number is read from the backend (priority, funding, methodology, validation):
 * the class counts, the ranked list, the High-Priority-and-low-funded flag, and the limitations.
 * "Export PDF" uses the browser's print-to-PDF, so it works offline and adds no dependency.
 */
import { combine, useResource } from '../api/client';
import { CLASS_ORDER, fmtDate, fmtPhp, fmtScore, useModel } from '../api/model';
import { RegionMap } from '../components/RegionMap';
import { BackendState, ClassBadge } from '../components/ui';
import { navigate } from '../state/router';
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

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0, 1.6fr) minmax(220px, 0.8fr)' }}>
        <section className="card" aria-labelledby="s-rank">
          <h2 id="s-rank" style={{ marginBottom: 8 }}>Regional ranking</h2>
          <table>
            <thead><tr><th>#</th><th>Region</th><th className="num">Score</th><th>Class</th><th className="num">Funds / family, FY {lastYear}</th><th>Notes</th></tr></thead>
            <tbody>
              {m.regions.map((r) => {
                const f = latest(r.psgc);
                return (
                  <tr key={r.psgc}>
                    <td>{r.priority.priority_rank ?? '–'}</td>
                    <td><strong>{r.priority.region_short}</strong></td>
                    <td className="num">{fmtScore(r.priority.priority_score)}</td>
                    <td><ClassBadge value={r.priority.priority_classification} short /></td>
                    <td className="num">{fmtPhp(f?.funding_per_family_php)}{f?.relatively_low_funded && ' ▼'}</td>
                    <td className="small">{[r.priority.calculation_status === 'provisional' && 'provisional', r.priority.method_sensitive && `rank ±${r.priority.largest_rank_shift}`].filter(Boolean).join(', ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="small muted" style={{ marginTop: 6 }}>▼ lowest third of regions that year. Score 0–100: {m.methodology?.formula}.</p>
        </section>
        <section className="card" aria-labelledby="s-map">
          <h2 id="s-map" style={{ marginBottom: 8 }}>Where</h2>
          <RegionMap geo={geo} regions={m.regions} height={360} onPick={(id) => navigate({ page: 'area', id })} />
        </section>
      </div>

      <section className="card" aria-labelledby="s-lim">
        <h2 id="s-lim" style={{ marginBottom: 6 }}>Read with these limits</h2>
        <ul className="small" style={{ columns: 2, margin: 0 }}>{v.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>
    </div>
  );
}
