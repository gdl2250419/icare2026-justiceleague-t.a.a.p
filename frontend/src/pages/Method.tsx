/**
 * Method & limits: the backend's methodology.json and validation_report.json, shown as published.
 * The ethical-use guidance asks that decision rules and limits be visible; here they are the
 * backend's own, not a description written for the UI.
 *
 * Layout and the UX laws behind it:
 * 1. "At a glance" row: four counts a reader can take in at once (Miller's Law, chunking).
 * 2. Limits next, as short numbered cards, not one long yellow wall (Serial Position: what a reader
 *    must know before using the ranking comes early; Chunking keeps each limit separate).
 * 3. How the score is built, as a left-to-right flow (indicator → factor → score → class), then one
 *    weight diagram where each factor's block holds its indicators (Common Region, Gestalt nesting),
 *    then the class scale. The raw formula sits under it in plain text.
 * 4. The checks, each with its visual answer first: a pass mark for the recalculation, bars for rank
 *    shifts (flagged regions in the warning colour: Von Restorff), a heat grid for correlations.
 * 5. What was left out, as a simple list. Detailed tables stay collapsed (Progressive Disclosure).
 */
import type { CSSProperties, ReactNode } from 'react';
import { useResource, combine } from '../api/client';
import { CLASS_STYLE, fmtDate, fmtNum, useModel } from '../api/model';
import { BackendState, PageHead, SourceBadge } from '../components/ui';
import type { PriorityClass, ValidationReportResponse } from '../api/contract.gen';
import './method.css';

type Validation = ValidationReportResponse['data'];
type Meth = NonNullable<ReturnType<typeof useModel>['methodology']>;

/** Same factor colours as the Region profile (Similarity across pages). */
const FACTOR_COLOR: Record<string, string> = { A: '#1f56c9', B: '#0b8a7d', C: '#6d4bd1', D: '#b7791f' };
const factorColor = (id: string) => FACTOR_COLOR[id] ?? '#7a8396';

export default function Method() {
  const m = useModel();
  const v = useResource('/api/validation');
  const state = combine({ ...m, status: m.status, retry: m.retry, stale: m.stale }, v);
  return (
    <>
      <PageHead eyebrow="Method & limits" title={m.methodology?.model_name ?? 'How the priority is computed'}
        intro={m.header ? <>How the score is built, how it was checked, and what it can't tell you. Model {m.header.model}, computed {fmtDate(m.header.at)}.</> : undefined} />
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
  const tested = v.sensitivity.by_region.filter((r) => r.largest_rank_shift != null);
  const sensitive = tested.filter((r) => r.method_sensitive);
  const flaggedPairs = v.correlations.filter((c) => c.flagged).length;
  return (
    <div className="mp">
      {/* 1. at a glance */}
      <div className="mp-glance">
        <Stat value={factorIds.length} label="factors" note={`built from ${indicatorIds.length} indicators`} />
        <Stat value={v.independent_verification.passed ? '✓' : '✕'} tone={v.independent_verification.passed ? 'ok' : 'bad'} label={v.independent_verification.passed ? 'recalculation passed' : 'recalculation failed'} note={`${v.independent_verification.regions_checked} regions checked independently`} />
        <Stat value={`${sensitive.length}/${tested.length}`} tone={sensitive.length ? 'warn' : 'ok'} label="regions sensitive to method" note="rank or class moves under other choices" />
        <Stat value={v.limitations.length} tone="warn" label="limits to keep in mind" note="listed below" />
      </div>

      {/* 2. limits */}
      <section className="card" aria-labelledby="lim-h">
        <div className="mp-head">
          <h2 id="lim-h">Keep these limits in mind</h2>
          <p className="card__sub">Read these before using the ranking for a decision.</p>
        </div>
        <ol className="mp-limits">{v.limitations.map((l) => <li key={l}>{l}</li>)}</ol>
      </section>

      {/* 3. how the score is built */}
      <section className="card" aria-labelledby="f-h">
        <div className="mp-head">
          <h2 id="f-h">How the score is built</h2>
          <p className="card__sub">Four steps, from measured data to a priority class.</p>
        </div>
        <ol className="mp-flow">
          <li><b>{indicatorIds.length} indicators</b><span>Measured for each region, such as storm frequency or poverty.</span></li>
          <li><b>0–100 by rank</b><span>Each indicator is ranked among regions: 0 = lowest risk, 100 = highest.</span></li>
          <li><b>{factorIds.length} factors</b><span>Indicators are combined by weight. A factor needs data for {meth.coverage_threshold_pct}% of its weight.</span></li>
          <li><b>Priority score</b><span>Factors are combined by weight into one 0–100 score, then sorted into classes.</span></li>
        </ol>

        <h3 className="mp-sub">Weights</h3>
        <Weights meth={meth} factorIds={factorIds} indicatorIds={indicatorIds} />

        <h3 className="mp-sub">Classes</h3>
        <ClassScale thresholds={meth.thresholds} />

        <dl className="mp-facts">
          <div><dt>Formula</dt><dd><code>{meth.formula}</code></dd></div>
          <div><dt>Ranking to 0–100</dt><dd><code>{meth.normalization_formula}</code></dd></div>
          <div><dt>Exposure</dt><dd>Families within {meth.exposure_radius_km} km of a storm centre</dd></div>
          <div><dt>Period</dt><dd>{meth.assessment_period.join(' to ')}</dd></div>
          <div><dt>Areas</dt><dd>{meth.geographic_reference}</dd></div>
        </dl>
      </section>

      {/* 4. checks */}
      <div className="mp-two">
        <section className="card" aria-labelledby="chk-h">
          <div className="mp-head">
            <h2 id="chk-h">Does the rank hold up?</h2>
            <p className="card__sub">Largest rank move for each region when weights and methods are changed. {v.sensitivity.rule.replace(/^method_sensitive if/, 'Flagged if')}.</p>
          </div>
          <Shifts rows={[...tested].sort((a, b) => (b.largest_rank_shift ?? 0) - (a.largest_rank_shift ?? 0) || name(a.region_psgc).localeCompare(name(b.region_psgc)))} name={name} />
          <p className="mp-legend small muted"><span><i style={{ background: '#d9a441' }} /> flagged</span><span><i style={{ background: 'var(--brand-3)' }} /> stable</span><span>bar = places the rank can move</span></p>
          <div className="mp-verify">
            <span className={`mp-verify__mark ${v.independent_verification.passed ? 'is-ok' : 'is-bad'}`} aria-hidden="true">{v.independent_verification.passed ? '✓' : '✕'}</span>
            <p className="small"><strong>Independent recalculation {v.independent_verification.passed ? 'passed' : 'failed'}.</strong> {v.independent_verification.regions_checked} regions were recomputed without the model's code; the largest difference was {v.independent_verification.largest_score_difference.toExponential(1)} points.</p>
          </div>
          <details>
            <summary>Sensitivity table</summary>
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
          <div className="mp-head">
            <h2 id="cor-h">Do the indicators repeat each other?</h2>
            <p className="card__sub">How closely each pair moves together across regions. Strongly linked pairs may count the same thing twice.{flaggedPairs > 0 && ` ${flaggedPairs} pairs are flagged (outlined).`}</p>
          </div>
          <Correlations v={v} ids={indicatorIds} />
          <div className="mp-scale" aria-hidden="true">
            <span>−1 opposite</span><i /><span>+1 same</span>
          </div>
          {(v.overlapping_pairs ?? []).length > 0 && (
            <details style={{ marginTop: 'var(--s3)' }}>
              <summary>Pairs built from overlapping data ({(v.overlapping_pairs ?? []).length})</summary>
              <ul className="small">{(v.overlapping_pairs ?? []).map((o) => <li key={o.pair.join()}><strong>{o.pair.join(' & ')}</strong>: {o.overlap}</li>)}</ul>
            </details>
          )}
        </section>
      </div>

      {/* 5. left out */}
      <section className="card" aria-labelledby="out-h">
        <div className="mp-head">
          <h2 id="out-h">Left out, and why</h2>
          <p className="card__sub">Parts of the original plan that the model does not include.</p>
        </div>
        <ul className="mp-out">
          {Object.entries({ ...meth.removed_from_spec_2_0, ...v.unavailable_indicators }).map(([k, why]) => <li key={k}><strong>{k}</strong><span>{why}</span></li>)}
        </ul>
        <p className="small muted" style={{ marginTop: 'var(--s4)' }}><strong>Funding:</strong> {meth.funding_method}.</p>
      </section>
      <p className="small muted"><SourceBadge>Source</SourceBadge> outputs/typhoon_risk/v{m.header?.model}/methodology.json and validation_report.json</p>
    </div>
  );
}

function Stat({ value, label, note, tone }: { value: ReactNode; label: string; note: string; tone?: 'ok' | 'warn' | 'bad' }) {
  return (
    <div className={`card mp-stat${tone ? ` mp-stat--${tone}` : ''}`}>
      <b>{value}</b>
      <span className="mp-stat__label">{label}</span>
      <span className="small muted">{note}</span>
    </div>
  );
}

/** Two-level weight diagram: each factor's width is its share of the score; inside, its indicators split it by their own weights (which add up to 100 per factor). */
function Weights({ meth, factorIds, indicatorIds }: { meth: Meth; factorIds: string[]; indicatorIds: string[] }) {
  return (
    <>
      <div className="mp-weights" role="img" aria-label={factorIds.map((f) => `${meth.factors[f].name} ${fmtNum(meth.factor_weight_pct[f])}%`).join(', ')}>
        {factorIds.map((f) => {
          const inds = indicatorIds.filter((i) => meth.indicators[i].factor === f);
          const total = inds.reduce((s, i) => s + meth.indicators[i].weight, 0) || 1;
          return (
            <div key={f} className="mp-weights__f" style={{ flexGrow: meth.factor_weight_pct[f], ['--c' as string]: factorColor(f) } as CSSProperties}>
              <div className="mp-weights__top"><b>{f}</b><span>{fmtNum(meth.factor_weight_pct[f])}%</span></div>
              <div className="mp-weights__inds">
                {inds.map((i) => <span key={i} style={{ flexGrow: meth.indicators[i].weight }} title={`${i} ${meth.indicators[i].name}: ${fmtNum((meth.indicators[i].weight / total) * 100)}% of ${f}`}>{i}</span>)}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mp-factors">
        {factorIds.map((f) => {
          const inds = indicatorIds.filter((i) => meth.indicators[i].factor === f);
          const total = inds.reduce((s, i) => s + meth.indicators[i].weight, 0) || 1;
          return (
            <div key={f} className="mp-factor" style={{ ['--c' as string]: factorColor(f) } as CSSProperties}>
              <h4><span className="mp-key">{f}</span>{meth.factors[f].name}<span className="mp-factor__pct">{fmtNum(meth.factor_weight_pct[f])}%</span></h4>
              <ul>
                {inds.map((i) => {
                  const x = meth.indicators[i];
                  return (
                    <li key={i}>
                      <div><strong>{x.name}</strong><span className="small muted">{x.unit} · {x.higher_is_riskier ? 'higher = riskier' : 'lower = riskier'}</span></div>
                      <span className="mp-factor__w">{inds.length > 1 ? `${fmtNum((x.weight / total) * 100)}%` : 'all'}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** 0–100 scale cut into the backend's classes. */
function ClassScale({ thresholds }: { thresholds: Record<string, number> }) {
  const t = Object.entries(thresholds).map(([cls, from]) => ({ cls: cls as PriorityClass, from })).sort((a, b) => a.from - b.from);
  const bands = t.map((b, i) => ({ ...b, to: t[i + 1]?.from ?? 100 }));
  return (
    <div className="mp-classes" role="img" aria-label={bands.map((b) => `${b.cls} from ${b.from}`).join(', ')}>
      <div className="mp-classes__bar">
        {bands.map((b) => (
          <span key={b.cls} style={{ flexGrow: b.to - b.from, background: CLASS_STYLE[b.cls].color, color: CLASS_STYLE[b.cls].ink }}>{b.cls}</span>
        ))}
      </div>
      <div className="mp-classes__ticks">
        {[...bands.map((b) => b.from), 100].map((x) => <span key={x} style={{ left: `${x}%` }}>{x}</span>)}
      </div>
    </div>
  );
}

/** Horizontal bars of the largest rank shift per region; flagged regions stand out in the warning colour. */
function Shifts({ rows, name }: { rows: Validation['sensitivity']['by_region']; name: (psgc: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.largest_rank_shift ?? 0));
  return (
    <ul className="mp-shifts">
      {rows.map((r) => (
        <li key={r.region_psgc} className={r.method_sensitive ? 'is-flag' : ''}>
          <span className="mp-shifts__name">{name(r.region_psgc)}</span>
          <span className="mp-shifts__bar"><b style={{ width: `${((r.largest_rank_shift ?? 0) / max) * 100}%` }} /></span>
          <span className="mp-shifts__n">±{r.largest_rank_shift}</span>
        </li>
      ))}
    </ul>
  );
}

/** Correlation matrix as given (no recomputation): a heat grid, lower triangle. */
function Correlations({ v, ids }: { v: Validation; ids: string[] }) {
  const get = (a: string, b: string) => v.correlations.find((c) => (c.pair[0] === a && c.pair[1] === b) || (c.pair[0] === b && c.pair[1] === a));
  const cols = ids.slice(0, -1);
  return (
    <div className="mp-corr" style={{ ['--n' as string]: cols.length } as CSSProperties} role="table" aria-label="Rank correlation between indicators">
      <span role="columnheader" />
      {cols.map((b) => <span key={b} role="columnheader" className="mp-corr__h">{b}</span>)}
      {ids.slice(1).flatMap((a, r) => [
        <span key={`${a}-h`} role="rowheader" className="mp-corr__h">{a}</span>,
        ...cols.map((b, c) => {
          if (c > r) return <span key={`${a}-${b}`} role="cell" />;
          const x = get(a, b), s = x?.spearman;
          const bg = s == null ? 'var(--surface-2)' : s >= 0 ? `rgba(31, 86, 201, ${0.08 + Math.abs(s) * 0.82})` : `rgba(194, 65, 12, ${0.08 + Math.abs(s) * 0.82})`;
          return (
            <span key={`${a}-${b}`} role="cell" className={`mp-corr__c${x?.flagged ? ' is-flag' : ''}`} style={{ background: bg, color: s != null && Math.abs(s) > 0.5 ? '#fff' : undefined }}
              title={x ? `${a}–${b}: Spearman ${s?.toFixed(2)}, n = ${x.n}${x.flagged ? ' (flagged)' : ''}` : undefined}>{s == null ? '—' : (Math.abs(s) < 0.05 ? 0 : s).toFixed(1)}</span>
          );
        }),
      ])}
    </div>
  );
}
