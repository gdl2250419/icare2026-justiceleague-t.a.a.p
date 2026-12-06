/**
 * Region profile: one region's result from the backend, from the headline down to the inputs.
 *
 * Order follows the backend's own structure (regional_priority → factor_results → indicator_results),
 * so the most decisive value comes first and the raw inputs last:
 * 1. score, rank, class, status (primary)
 * 2. the four factor scores with their weights and data coverage (secondary)
 * 3. every indicator: raw value in the backend's unit, 0–100 score, weight, availability (secondary)
 * 4. LGU disaster funds by fiscal year (context; never part of the score, as the backend states)
 * 5. storms whose centre crossed the region (context, from the storm index)
 * Sources, methods and warnings sit in collapsed details (tertiary). Progressive disclosure keeps
 * the first screen to a handful of numbers (Miller's Law).
 */
import { useMemo } from 'react';
import { useResource } from '../api/client';
import { CLASS_STYLE, categoryColor, fmtDay, fmtNum, fmtPhp, fmtPhpBig, fmtRaw, fmtScore, useModel, type RegionView } from '../api/model';
import { BackendState, ClassBadge, Empty, Kpi, PageHead, ScoreBar } from '../components/ui';
import { href, navigate } from '../state/router';

export default function Region({ id }: { id?: string }) {
  const m = useModel();
  const r = m.regions.find((x) => x.psgc === id) ?? null;
  return (
    <>
      <PageHead eyebrow="Region profile" title={r ? r.priority.region_name : 'Region profiles'}
        intro="Everything the backend computed for one region: the priority result, the factors and indicators behind it, and the disaster funds reported by its LGUs." />
      <BackendState {...m} onRetry={m.retry} height={420}>
        {() => (
          <>
            <label className="field" style={{ maxWidth: 420, marginBottom: 'var(--s5)' }}>Region
              <select value={r?.psgc ?? ''} onChange={(e) => navigate({ page: 'area', id: e.target.value })}>
                {!r && <option value="">Choose a region…</option>}
                {m.regions.map((x) => <option key={x.psgc} value={x.psgc}>{x.priority.priority_rank != null ? `#${x.priority.priority_rank} ` : ''}{x.priority.region_short} · {x.priority.region_name}</option>)}
              </select>
            </label>
            {r ? <Profile r={r} m={m} /> : id ? <Empty>The backend has no region with code {id}.</Empty> : <Empty>Choose a region to see its profile.</Empty>}
          </>
        )}
      </BackendState>
    </>
  );
}

function Profile({ r, m }: { r: RegionView; m: ReturnType<typeof useModel> }) {
  const p = r.priority;
  const style = CLASS_STYLE[p.priority_classification];
  const thresholds = Object.values(m.methodology?.thresholds ?? {});
  const factorName = (id: string) => m.methodology?.factors[id]?.name ?? id;
  return (
    <>
      <div className="grid grid-4">
        <Kpi label="Priority rank" value={p.priority_rank != null ? <>#{p.priority_rank}<small style={{ fontSize: '1rem', color: 'var(--muted)' }}> of {m.regions.filter((x) => x.priority.priority_rank != null).length}</small></> : '—'} note={p.priority_rank == null ? 'Not ranked: missing factors' : '1 = highest priority'} />
        <Kpi label="Priority score" value={fmtScore(p.priority_score)}
          note={p.priority_score == null ? `Range ${fmtScore(p.score_if_missing_factors_lowest)}–${fmtScore(p.score_if_missing_factors_highest)} if the missing factors were known` : '0–100, relative to the other regions'}
          badge={<ScoreBar score={p.priority_score} thresholds={thresholds} color={style.color} label="Priority score" />} />
        <Kpi label="Class" value={<ClassBadge value={p.priority_classification} />} note={p.calculation_status === 'definitive' ? 'Definitive: all factors have data' : 'Provisional: some factors lack data'} />
        <Kpi label="Robustness" value={p.method_sensitive == null ? '—' : p.method_sensitive ? 'Sensitive' : 'Stable'}
          note={p.largest_rank_shift != null ? `Rank moves up to ${p.largest_rank_shift} places across method variants; class changes in ${fmtScore(p.share_of_variants_with_class_change_pct)}%` : 'Not tested: no score'} />
      </div>
      {p.warnings.length > 0 && <ul className="note note--warn" style={{ marginTop: 'var(--s4)', paddingLeft: '2em' }}>{p.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}

      <div className="grid grid-2" style={{ marginTop: 'var(--s5)' }}>
        <section className="card" aria-labelledby="fac-h">
          <h2 id="fac-h">Factors</h2>
          <p className="card__sub" style={{ marginBottom: 'var(--s4)' }}>0–100, higher = riskier. Weight is each factor's share of the score.</p>
          <div className="bars">
            {r.factors.map((f) => (
              <div key={f.factor_id}>
                <div className="bars__row">
                  <span><strong>{f.factor_id}</strong> {f.factor_name}</span>
                  <ScoreBar score={f.factor_score} thresholds={[]} color="var(--brand-2)" label={f.factor_name} />
                  <span className="num"><strong>{fmtScore(f.factor_score)}</strong></span>
                </div>
                <p className="small muted" style={{ margin: '2px 0 8px' }}>
                  Weight {fmtNum(f.factor_weight_pct, 1)}% · data for {fmtNum(f.coverage_of_applicable_weight)}% of its weight
                  {f.status !== 'calculated' && <> · <span className="flag">{f.status.replace(/_/g, ' ')}</span></>}
                  {f.factor_score == null && f.factor_score_unsupported != null && <> · {fmtScore(f.factor_score_unsupported)} on partial data (not used)</>}
                </p>
              </div>
            ))}
          </div>
        </section>
        <Funding r={r} />
      </div>

      <section className="card" style={{ marginTop: 'var(--s5)' }} aria-labelledby="ind-h">
        <h2 id="ind-h">Indicators</h2>
        <p className="card__sub" style={{ marginBottom: 'var(--s4)' }}>Raw values in the backend's units. The 0–100 score is the region's rank among the regions with a value.</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Indicator</th><th className="num">Raw value</th><th className="num">Score</th><th className="num">Weight</th><th>Data</th></tr></thead>
            <tbody>
              {r.indicators.map((i) => (
                <tr key={i.indicator_id}>
                  <td>
                    <strong>{i.indicator_id}</strong> {i.indicator_name}<br />
                    <span className="small muted">{factorName(i.factor_id)} · {i.direction_of_risk === 'higher_is_riskier' ? 'higher = riskier' : 'lower = riskier'} · {i.reference_period}</span>
                    <details className="small"><summary>Source and method</summary><p>{i.transformation_method}</p><p className="muted"><code>{i.source_dataset}</code></p></details>
                    {i.warnings.length > 0 && <ul className="warnings">{i.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
                  </td>
                  <td className="num">{fmtRaw(i.raw_value, i.unit)}</td>
                  <td className="num"><strong>{fmtScore(i.normalized_score)}</strong></td>
                  <td className="num">{i.adjusted_weight == null ? '—' : fmtNum(i.adjusted_weight, 1)}{i.adjusted_weight != null && i.adjusted_weight !== i.original_weight && <><br /><span className="small muted">was {fmtNum(i.original_weight)}</span></>}</td>
                  <td>{i.availability_status === 'available' ? <span className="muted small">available</span> : <span className="flag">{i.availability_status.replace(/_/g, ' ')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Storms psgc={r.psgc} />
    </>
  );
}

/** LGU disaster fund appropriations per family, by fiscal year (funding_comparison). */
function Funding({ r }: { r: RegionView }) {
  const rows = r.funding;
  const max = Math.max(...rows.map((x) => x.funding_per_family_php ?? 0), 1);
  return (
    <section className="card" aria-labelledby="fund-h">
      <h2 id="fund-h">LGU disaster funds per family</h2>
      <p className="card__sub" style={{ marginBottom: 'var(--s4)' }}>Approved LDRRMF appropriations, nominal pesos. Context only: the backend never uses funding in the score.</p>
      {!rows.length ? <Empty>The backend has no funding rows for this region.</Empty> : (
        <>
          <div className="bars" role="list">
            {rows.map((x) => (
              <div key={x.fiscal_year} className="bars__row" role="listitem" title={x.warnings.join('\n')}>
                <span>FY {x.fiscal_year}{x.relatively_low_funded && <> <span className="flag">low third</span></>}</span>
                <span className="scorebar" aria-hidden="true">{x.funding_per_family_php != null && <b style={{ width: `${(x.funding_per_family_php / max) * 100}%`, background: x.relatively_low_funded ? '#ef6548' : 'var(--brand-2)' }} />}</span>
                <span className="num">{fmtPhp(x.funding_per_family_php)}</span>
              </div>
            ))}
          </div>
          <details style={{ marginTop: 'var(--s4)' }}>
            <summary>Totals, LGUs reporting and notes</summary>
            <div className="table-wrap">
              <table>
                <thead><tr><th>FY</th><th className="num">Approved</th><th className="num">Per exposed family</th><th className="num">LGUs</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.fiscal_year}>
                      <td>{x.fiscal_year}</td>
                      <td className="num">{fmtPhpBig(x.approved_funding_php)}</td>
                      <td className="num">{fmtPhp(x.funding_per_exposed_family_php)}</td>
                      <td className="num">{x.lgus_reporting} / {x.lgus_expected}</td>
                      <td className="small">{x.relative_funding_status.replace(/_/g, ' ')}{x.relatively_low_funded_high_priority && <> · <span className="flag">low-funded &amp; High Priority</span></>}
                        {x.warnings.length > 0 && <ul className="warnings">{x.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <p className="small muted" style={{ marginTop: 8 }}>"Low third" = lowest third of regions in that fiscal year. It does not show need or a funding gap.</p>
        </>
      )}
    </section>
  );
}

/** Storms whose centre crossed this region (storms_index.crossed_regions). */
function Storms({ psgc }: { psgc: string }) {
  const idx = useResource('/api/storms');
  const crossed = useMemo(() => (idx.data?.storms ?? []).filter((s) => s.crossed_regions.includes(psgc))
    .sort((a, b) => (b.peak_wind_kph ?? -1) - (a.peak_wind_kph ?? -1)), [idx.data, psgc]);
  return (
    <section className="card" style={{ marginTop: 'var(--s5)' }} aria-labelledby="st-h">
      <h2 id="st-h">Storms whose centre crossed this region</h2>
      <BackendState {...idx} onRetry={idx.retry} height={160}>
        {() => crossed.length === 0 ? <Empty>No storm in the backend's storm data ({idx.data!.seasons.join('–')}) crossed this region.</Empty> : (
          <>
            <p className="card__sub" style={{ marginBottom: 'var(--s3)' }}>{crossed.length} storms, {idx.data!.seasons.join('–')}, strongest first. Peak wind is at the storm centre over the whole track.</p>
            <ul className="storm-list">
              {crossed.slice(0, 12).map((s) => (
                <li key={s.sid}>
                  <a href={href({ page: 'home', storm: s.sid })}>
                    <span className="storm-list__cat" style={{ background: categoryColor(s.peak_category) }}>{s.peak_category ?? '—'}</span>
                    <strong>{s.local_name ? `${s.local_name} (${s.name ?? 'unnamed'})` : s.name ?? 'Unnamed'}</strong>
                    <span className="muted small">{fmtDay(s.start)} · {s.peak_wind_kph != null ? `${s.peak_wind_kph} km/h` : 'no wind data'}</span>
                  </a>
                </li>
              ))}
            </ul>
            {crossed.length > 12 && <p className="small muted">and {crossed.length - 12} more.</p>}
          </>
        )}
      </BackendState>
    </section>
  );
}
