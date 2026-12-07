/**
 * Priorities: the backend's primary output, the regional typhoon priority ranking (risk/run.py,
 * regional_priority + factor_results). It is the dashboard's front page because it is what the
 * model exists to produce.
 *
 * - Hierarchy follows the backend: rank, score and class first; the four factor scores next;
 *   status, sensitivity and warnings as flags; indicators wait for the region profile.
 * - Miller's Law: four class counts, then one ordered list of 18 rows (fits on one screen).
 * - Von Restorff: only the class colour is saturated; everything else stays neutral.
 * - Values are shown as the backend gives them (score to one decimal, never re-ranked or re-classed).
 */
import { useMemo } from 'react';
import { CLASS_ORDER, CLASS_STYLE, fmtDate, fmtScore, useModel, type RegionView } from '../api/model';
import { BackendState, ClassBadge, Empty, Kpi, PageHead, ScoreBar, SourceBadge, Takeaway } from '../components/ui';
import { href } from '../state/router';

const TIERS = ['xl', 'lg', 'md', 'sm'] as const;

export default function Priorities() {
  const m = useModel();
  return (
    <>
      <PageHead eyebrow="Regional typhoon priority" title="Which regions need typhoon preparedness first"
        intro={m.methodology
          ? <>The backend ranks the 18 regions with {m.methodology.formula.replace('priority_score', 'score')} (Hazard, Exposure, Vulnerability, Past damage), each factor scored 0–100 by rank among regions. Scores compare regions with each other; they are not probabilities.</>
          : 'Loading the model from the backend…'} />
      <BackendState {...m} onRetry={m.retry} height={480}>
        {() => <Body m={m} />}
      </BackendState>
    </>
  );
}

function Body({ m }: { m: ReturnType<typeof useModel> }) {
  const thresholds = Object.values(m.methodology?.thresholds ?? {});
  const counts = useMemo(() => Object.fromEntries(CLASS_ORDER.map((c) => [c, m.regions.filter((r) => r.priority.priority_classification === c)])), [m.regions]);
  const factorNames = m.methodology?.factors ?? {};
  const factorIds = Object.keys(factorNames).sort();
  if (!m.regions.length) return <Empty>The backend returned no regions.</Empty>;
  const high = counts['High Priority'];
  return (
    <>
      <Takeaway meta={<>
        <SourceBadge>Model {m.header?.model} · computed {fmtDate(m.header?.at)}</SourceBadge>
        <span>Assessment period {m.regions[0].priority.assessment_period_start.slice(0, 4)}–{m.regions[0].priority.assessment_period_end.slice(0, 4)}</span>
      </>}>
        {high.length
          ? <>{high.length} of {m.regions.length} regions are classed <strong>High Priority</strong>: {high.map((r) => r.priority.region_short).join(', ')}.</>
          : <>No region is classed High Priority in this run.</>}
        {' '}Use the ranking to decide where to look first, not to allocate funds by formula.
      </Takeaway>

      {/* Class counts as a ranked row: card size steps down with priority (size = importance, read
          before any number), each filled solid in its class colour (Similarity: the same colour as the
          class badges and score bars). */}
      <div className="kpi-tiers">
        {CLASS_ORDER.filter((c) => c !== 'Unclassified' || counts[c].length).map((c, i) => (
          <Kpi key={c} label={c} value={counts[c].length} tier={TIERS[i]}
            tone={{ bg: CLASS_STYLE[c].color, ink: CLASS_STYLE[c].ink }}
            note={m.methodology?.thresholds[c] != null ? `score ≥ ${m.methodology.thresholds[c]}` : c === 'Unclassified' ? 'missing factors, no score' : undefined}
            dots={{ total: m.regions.length, filled: counts[c].length, color: 'currentColor' }} />
        ))}
      </div>

      <section className="card" style={{ marginTop: 'var(--s5)' }} aria-labelledby="rank-h">
        <div className="card__head">
          <div>
            <h2 id="rank-h">Ranking of the {m.regions.length} regions</h2>
            <p className="card__sub">Ticks on the bars mark the class thresholds ({thresholds.filter((t) => t > 0).join(' and ')}). Factor columns are 0–100 (higher = riskier).</p>
          </div>
          <button className="btn" onClick={() => exportCsv(m.regions, factorIds)}>Export CSV</button>
        </div>
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Regions ranked by the backend's priority score</caption>
            <thead>
              <tr>
                <th>#</th><th>Region</th><th style={{ minWidth: 180 }}>Priority score</th><th>Class</th>
                {factorIds.map((f) => <th key={f} className="num" title={factorNames[f].name}>{f}<span className="sr-only"> {factorNames[f].name}</span></th>)}
                <th>Checks</th>
              </tr>
            </thead>
            <tbody>
              {m.regions.map((r) => <Row key={r.psgc} r={r} thresholds={thresholds} factorIds={factorIds} />)}
            </tbody>
          </table>
        </div>
        <p className="card__sub" style={{ marginTop: 8 }}>
          {factorIds.map((f) => `${f} ${factorNames[f].name} (${factorNames[f].weight})`).join(' · ')}. Weights in points out of {factorIds.reduce((s, f) => s + factorNames[f].weight, 0)}.
        </p>
      </section>

      <p className="note" style={{ marginTop: 'var(--s5)' }}>
        <strong>Sensitivity:</strong> a region is flagged when its class changes, or its rank moves by 3 or more, in any of the backend's alternative weightings and methods. <strong>Provisional</strong> means at least one factor lacks data; the backend then gives the range the score could take. See <a href={href({ page: 'method' })}>Method &amp; limits</a>.
      </p>
    </>
  );
}

function Row({ r, thresholds, factorIds }: { r: RegionView; thresholds: number[]; factorIds: string[] }) {
  const p = r.priority;
  const style = CLASS_STYLE[p.priority_classification];
  const byId = new Map(r.factors.map((f) => [f.factor_id, f]));
  return (
    <tr>
      <td><span className="rank" style={{ background: style.color, color: style.ink }}>{p.priority_rank ?? '–'}</span></td>
      <td>
        <a href={href({ page: 'area', id: p.region_psgc })}><strong>{p.region_short}</strong></a>
        <br /><span className="small muted">{p.region_name}</span>
      </td>
      <td>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <ScoreBar score={p.priority_score} thresholds={thresholds} color={style.color} label={`${p.region_short} priority score`} />
          <strong style={{ minWidth: 40, textAlign: 'right' }}>{fmtScore(p.priority_score)}</strong>
        </div>
        {p.priority_score == null && (
          <span className="small muted">Could be {fmtScore(p.score_if_missing_factors_lowest)}–{fmtScore(p.score_if_missing_factors_highest)} with the missing factor{p.insufficient_factors.length === 1 ? '' : 's'} ({p.insufficient_factors.join(', ')})</span>
        )}
      </td>
      <td><ClassBadge value={p.priority_classification} short /></td>
      {factorIds.map((f) => {
        const x = byId.get(f);
        return <td key={f} className="num" title={x ? `${x.factor_name}: ${x.status}` : undefined}>{x?.factor_score == null ? <span className="muted">—</span> : fmtScore(x.factor_score)}</td>;
      })}
      <td style={{ fontSize: '0.8rem' }}>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {p.calculation_status === 'provisional' && <span className="flag">Provisional</span>}
          {p.method_sensitive && <span className="flag" title={`Largest rank shift ${p.largest_rank_shift}; class changed in ${fmtScore(p.share_of_variants_with_class_change_pct)}% of variants`}>Method-sensitive (±{p.largest_rank_shift})</span>}
          {p.data_completeness_pct < 100 && <span className="flag">{Math.round(p.data_completeness_pct)}% data</span>}
          {p.calculation_status === 'definitive' && !p.method_sensitive && p.data_completeness_pct >= 100 && <span className="muted">Stable</span>}
        </div>
        {p.warnings.length > 0 && <ul className="warnings">{p.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      </td>
    </tr>
  );
}

/** Postel's Law: one click exports the backend's ranking in a format any tool reads (values unrounded). */
function exportCsv(regions: RegionView[], factorIds: string[]) {
  const head = ['priority_rank', 'region_psgc', 'region_name', 'priority_score', 'priority_classification', 'calculation_status', ...factorIds.map((f) => `factor_${f}`), 'method_sensitive', 'largest_rank_shift', 'data_completeness_pct', 'warnings'];
  const rows = regions.map((r) => {
    const p = r.priority, f = new Map(r.factors.map((x) => [x.factor_id, x.factor_score]));
    return [p.priority_rank, p.region_psgc, p.region_name, p.priority_score, p.priority_classification, p.calculation_status, ...factorIds.map((id) => f.get(id)), p.method_sensitive, p.largest_rank_shift, p.data_completeness_pct, p.warnings.join('; ')];
  });
  const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'regional_priority.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}
