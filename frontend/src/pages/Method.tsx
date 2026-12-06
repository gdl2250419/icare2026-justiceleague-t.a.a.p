/**
 * Method & limits: the backend's methodology.json and validation_report.json, shown as published.
 * The ethical-use guidance asks that decision rules and limits be visible; here they are the
 * backend's own, not a description written for the UI.
 *
 * Order: limitations first (what a reader must know before using the ranking), then the formula
 * and weights, then the checks (verification, sensitivity, indicator correlations), then what was
 * left out and why. Long tables are collapsed (progressive disclosure).
 */
import { useResource, combine } from '../api/client';
import { fmtDate, fmtNum, useModel } from '../api/model';
import { BackendState, PageHead, SourceBadge } from '../components/ui';
import type { ValidationReportResponse } from '../api/contract.gen';

type Validation = ValidationReportResponse['data'];

export default function Method() {
  const m = useModel();
  const v = useResource('/api/validation');
  const state = combine({ ...m, status: m.status, retry: m.retry, stale: m.stale }, v);
  return (
    <>
      <PageHead eyebrow="Method & limits" title={m.methodology?.model_name ?? 'How the priority is computed'}
        intro={m.header ? <>Model {m.header.model}, schema {m.header.schema}, computed {fmtDate(m.header.at)}. Everything on this page comes from the backend's published method and validation report.</> : undefined} />
      <BackendState {...state} onRetry={state.retry} height={480}>
        {() => <Body m={m} v={v.data!.data} />}
      </BackendState>
    </>
  );
}

function Body({ m, v }: { m: ReturnType<typeof useModel>; v: Validation }) {
  const meth = m.methodology!;
  const factorIds = Object.keys(meth.factors).sort();
  const indicatorIds = Object.keys(meth.indicators).sort();
  const name = (psgc: string) => m.regions.find((r) => r.psgc === psgc)?.priority.region_short ?? psgc;
  const sensitive = v.sensitivity.by_region.filter((r) => r.method_sensitive);
  return (
    <div className="grid" style={{ gap: 'var(--s5)' }}>
      <section className="card note--warn" aria-labelledby="lim-h">
        <h2 id="lim-h">Limits to state when showing results</h2>
        <ul>{v.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>

      <div className="grid grid-2">
        <section className="card" aria-labelledby="f-h">
          <h2 id="f-h">Formula</h2>
          <p style={{ margin: 'var(--s3) 0' }}><code>{meth.formula}</code></p>
          <ul className="small">
            <li>Each indicator becomes 0–100 by {meth.normalization.replace(/_/g, ' ')}: <code>{meth.normalization_formula}</code></li>
            <li>A factor needs data for at least {meth.coverage_threshold_pct}% of its weight.</li>
            <li>Classes: {Object.entries(meth.thresholds).map(([k, t]) => `${k} ≥ ${t}`).join(' · ')}.</li>
            <li>Exposure counts families within {meth.exposure_radius_km} km of a storm centre.</li>
            <li>Assessment period {meth.assessment_period.join(' to ')}. {meth.geographic_reference}.</li>
          </ul>
        </section>
        <section className="card" aria-labelledby="w-h">
          <h2 id="w-h">Factors and indicators</h2>
          <div className="table-wrap" style={{ marginTop: 'var(--s3)' }}>
            <table>
              <thead><tr><th>Factor / indicator</th><th className="num">Weight</th><th>Unit</th></tr></thead>
              <tbody>
                {factorIds.flatMap((f) => [
                  <tr key={f} style={{ background: 'var(--surface-2)' }}><td><strong>{f} {meth.factors[f].name}</strong></td><td className="num"><strong>{meth.factors[f].weight}</strong> <span className="small muted">({fmtNum(meth.factor_weight_pct[f], 1)}%)</span></td><td /></tr>,
                  ...indicatorIds.filter((i) => meth.indicators[i].factor === f).map((i) => (
                    <tr key={i}><td>{i} {meth.indicators[i].name}<br /><span className="small muted">{meth.indicators[i].higher_is_riskier ? 'higher = riskier' : 'lower = riskier'} · {meth.indicators[i].reference_period}</span></td><td className="num">{meth.indicators[i].weight}</td><td className="small">{meth.indicators[i].unit}</td></tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="grid grid-2">
        <section className="card" aria-labelledby="chk-h">
          <h2 id="chk-h">Checks</h2>
          <ul style={{ marginTop: 'var(--s3)' }}>
            <li><strong>Independent recalculation {v.independent_verification.passed ? 'passed' : 'failed'}</strong>: {v.independent_verification.regions_checked} regions recomputed without the model's code; largest difference {v.independent_verification.largest_score_difference.toExponential(1)}.</li>
            <li><strong>Sensitivity</strong>: {v.sensitivity.rule}. {sensitive.length} of {v.sensitivity.by_region.length} regions are flagged{sensitive.length ? `: ${sensitive.map((r) => `${name(r.region_psgc)} (±${r.largest_rank_shift})`).join(', ')}` : ''}.</li>
          </ul>
          <details>
            <summary>Sensitivity by region</summary>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Region</th><th className="num">Variants</th><th className="num">Class changed</th><th className="num">Largest rank shift</th></tr></thead>
                <tbody>{v.sensitivity.by_region.map((r) => (
                  <tr key={r.region_psgc}><td>{name(r.region_psgc)}</td><td className="num">{r.variants_tested}</td><td className="num">{r.variants_with_class_change ?? '—'}</td><td className="num">{r.largest_rank_shift ?? '—'}{r.method_sensitive && <> <span className="flag">flagged</span></>}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        </section>
        <section className="card" aria-labelledby="cor-h">
          <h2 id="cor-h">Do the indicators repeat each other?</h2>
          <p className="card__sub">Spearman rank correlation across regions, as reported by the backend. Flagged pairs may double-count the same thing.</p>
          <Correlations v={v} ids={indicatorIds} />
          {(v.overlapping_pairs ?? []).length > 0 && (
            <details style={{ marginTop: 'var(--s3)' }}>
              <summary>Pairs built from overlapping data ({(v.overlapping_pairs ?? []).length})</summary>
              <ul className="small">{(v.overlapping_pairs ?? []).map((o) => <li key={o.pair.join()}><strong>{o.pair.join(' & ')}</strong>: {o.overlap}</li>)}</ul>
            </details>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="out-h">
        <h2 id="out-h">Left out, and why</h2>
        <div className="table-wrap" style={{ marginTop: 'var(--s3)' }}>
          <table>
            <tbody>{Object.entries({ ...meth.removed_from_spec_2_0, ...v.unavailable_indicators }).map(([k, why]) => <tr key={k}><td><strong>{k}</strong></td><td className="small">{why}</td></tr>)}</tbody>
          </table>
        </div>
        <p className="small muted" style={{ marginTop: 'var(--s3)' }}>Funding: {meth.funding_method}.</p>
      </section>
      <p className="small muted"><SourceBadge>Source</SourceBadge> outputs/typhoon_risk/v{m.header?.model}/methodology.json and validation_report.json</p>
    </div>
  );
}

/** Correlation matrix as given (no recomputation): a heat table, lower triangle. */
function Correlations({ v, ids }: { v: Validation; ids: string[] }) {
  const get = (a: string, b: string) => v.correlations.find((c) => (c.pair[0] === a && c.pair[1] === b) || (c.pair[0] === b && c.pair[1] === a));
  return (
    <div className="table-wrap" style={{ marginTop: 'var(--s3)' }}>
      <table className="corr">
        <thead><tr><th /><>{ids.slice(0, -1).map((i) => <th key={i} className="num">{i}</th>)}</></tr></thead>
        <tbody>
          {ids.slice(1).map((a, r) => (
            <tr key={a}>
              <th>{a}</th>
              {ids.slice(0, -1).map((b, c) => {
                if (c > r) return <td key={b} />;
                const x = get(a, b);
                const s = x?.spearman;
                const bg = s == null ? undefined : s >= 0 ? `rgba(165, 15, 21, ${Math.abs(s) * 0.7})` : `rgba(29, 92, 150, ${Math.abs(s) * 0.7})`;
                return <td key={b} className="num" style={{ background: bg, color: s != null && Math.abs(s) > 0.55 ? '#fff' : undefined, outline: x?.flagged ? '2px solid #0f1b2d' : undefined }} title={x ? `${a}–${b}: Spearman ${s?.toFixed(2)}, n = ${x.n}${x.flagged ? ' (flagged)' : ''}` : undefined}>{s == null ? '—' : s.toFixed(2)}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
