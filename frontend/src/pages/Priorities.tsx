/**
 * Priorities: which regions the active simulated storm puts at most risk (pre-emptive: the ranking
 * follows the storm picked in the storm bar, sim/activeStorm.ts). The score is the map's Region risk
 * (regionRisk.ts), so this page, the map and the action plan always agree.
 *
 * - Miller's Law: four risk-level counts, then one ordered list of 18 rows.
 * - Each row says why: wind felt, hours at storm force, similar past storms that hit it, and the
 *   people's exposure and vulnerability (the backend model's factors B and C).
 * - The model's long-run (2006–2025) priority stays available, folded, as background: it supplies
 *   the exposure and vulnerability and each region's standing preparation.
 */
import { useMemo } from 'react';
import { CLASS_ORDER, CLASS_STYLE, fmtDate, fmtScore, useModel, type RegionView } from '../api/model';
import { BackendState, ClassBadge, Empty, Kpi, PageHead, ScoreBar, SourceBadge, Takeaway } from '../components/ui';
import { RISK_LEVELS } from '../sim/regionRisk';
import { useStormRisk, type StormRisk } from '../sim/useStormRisk';
import { CUSTOM_ID } from '../sim/customStorm';
import { href } from '../state/router';
import './plan.css';

const TIERS = ['xl', 'lg', 'md', 'sm'] as const;

export default function Priorities() {
  const m = useModel();
  const s = useStormRisk();
  return (
    <>
      <PageHead eyebrow="Storm priorities" title="Which regions this storm puts at most risk"
        intro={<>Regions ranked by the simulated storm's risk to them: the wind it brings, how long it stays, what similar past storms did there, and how exposed and vulnerable the people are. Scores compare regions; they are not probabilities. <a href={href({ page: 'method' })}>How it's scored</a></>} />
      {s.status === 'none'
        ? <Empty>No custom storm has been plotted in this browser yet. <a href={href({ page: 'home', storm: CUSTOM_ID })}>Plot one on the map</a>, or pick Amihan or Bagwis above.</Empty>
        : <BackendState status={s.status === 'ready' && m.status === 'ready' ? 'ready' : s.status === 'error' || m.status === 'error' ? 'error' : 'loading'} error={s.error ?? m.error} onRetry={s.retry} height={480}>
          {() => <Body m={m} s={s} />}
        </BackendState>}
    </>
  );
}

function Body({ m, s }: { m: ReturnType<typeof useModel>; s: StormRisk }) {
  const byId = useMemo(() => new Map(m.regions.map((r) => [r.psgc, r])), [m.regions]);
  const rows = s.ranked;
  const counts = RISK_LEVELS.map((l) => ({ ...l, rows: rows.filter((r) => r.level === l.level) }));
  const top = rows.filter((r) => r.level === 'Very high' || r.level === 'High');
  const nAnalogs = s.view?.analogs.length ?? 0;
  if (!rows.length) return <Empty>No regions to rank.</Empty>;
  const name = (id: string) => byId.get(id)?.priority.region_short ?? id;
  return (
    <>
      <Takeaway meta={<>
        <span className="plan-simtag">Simulated · not a PAGASA forecast</span>
        <SourceBadge>Exposure and vulnerability: model {m.header?.model}, computed {fmtDate(m.header?.at)}</SourceBadge>
      </>}>
        {top.length
          ? <>{s.name.charAt(0).toUpperCase() + s.name.slice(1)} puts <strong>{top.map((r) => name(r.psgc)).join(', ')}</strong> at {top.some((r) => r.level === 'Very high') ? 'very high or high' : 'high'} risk.</>
          : <>{s.name.charAt(0).toUpperCase() + s.name.slice(1)} puts no region at high risk. Highest: {name(rows[0].psgc)} ({rows[0].level.toLowerCase()}).</>}
        {' '}Prepare there first.
      </Takeaway>

      <div className="kpi-tiers">
        {counts.map((c, i) => (
          <Kpi key={c.level} label={`${c.level} risk`} value={c.rows.length} tier={TIERS[i]}
            tone={{ bg: c.color, ink: '#1b1b1b' }} note={`score ≥ ${c.min}`}
            dots={{ total: rows.length, filled: c.rows.length, color: 'currentColor' }} />
        ))}
      </div>

      <section className="card" style={{ marginTop: 'var(--s5)' }} aria-labelledby="rank-h">
        <div className="card__head">
          <div>
            <h2 id="rank-h">Ranking of the {rows.length} regions for {s.name}</h2>
            <p className="card__sub">Higher score = more risk from this storm. Ticks mark the level cut-offs (20, 40, 60).</p>
          </div>
          <button className="btn" onClick={() => exportCsv(s, byId)}>Export CSV</button>
        </div>
        <div className="table-wrap">
          <table className="rank-cards">
            <caption className="sr-only">Regions ranked by the simulated storm's risk</caption>
            <thead>
              <tr>
                <th>#</th><th>Region</th><th style={{ minWidth: 180 }}>Storm risk</th><th>Level</th>
                <th className="num">Wind felt</th><th className="num">Hours at storm force</th><th className="num">Similar past storms that hit it</th>
                <th className="num" title="Population exposure and socioeconomic vulnerability (model factors B and C)">People at risk</th><th className="num">Long-run rank</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const v = byId.get(r.psgc);
                return (
                  <tr key={r.psgc}>
                    <td className="rc-rank"><span className="rank" style={{ background: r.color, color: '#1b1b1b' }}>{r.rank}</span></td>
                    <td className="rc-name">
                      <a href={href({ page: 'area', id: r.psgc })}><strong>{name(r.psgc)}</strong></a>
                      <br /><span className="small muted">{v?.priority.region_name}</span>
                    </td>
                    <td className="rc-score">
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <ScoreBar score={r.score} thresholds={[20, 40, 60]} color={r.color} label={`${name(r.psgc)} storm risk`} />
                        <strong style={{ minWidth: 40, textAlign: 'right' }}>{fmtScore(r.score)}</strong>
                      </div>
                    </td>
                    <td className="rc-level"><span className="risk-badge" style={{ background: r.color }}>{r.level}</span></td>
                    <td className="num rc-fact" data-label="Wind felt">{r.feltWindKph >= 39 ? `${r.feltWindKph} km/h` : <span className="muted">little</span>}</td>
                    <td className="num rc-fact" data-label="Storm-force hours">{r.galeHours ? `${Math.round(r.galeHours)} h` : <span className="muted">0</span>}</td>
                    <td className="num rc-fact" data-label="Past storms hit">{r.pastHits.length} of {nAnalogs}</td>
                    <td className="num rc-fact" data-label="People at risk">{r.parts.vulnerability}</td>
                    <td className="num rc-fact" data-label="Long-run rank">{v?.priority.priority_rank ?? '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <LongRun m={m} />
    </>
  );
}

/** The model's long-run priority (2006–2025), folded: background for the storm ranking above. */
function LongRun({ m }: { m: ReturnType<typeof useModel> }) {
  const thresholds = Object.values(m.methodology?.thresholds ?? {});
  const factorNames = m.methodology?.factors ?? {};
  const factorIds = Object.keys(factorNames).sort();
  const counts = Object.fromEntries(CLASS_ORDER.map((c) => [c, m.regions.filter((r) => r.priority.priority_classification === c).length]));
  return (
    <details className="card" style={{ marginTop: 'var(--s5)' }}>
      <summary><strong>Background: long-run typhoon priority, {m.regions[0]?.priority.assessment_period_start.slice(0, 4)}–{m.regions[0]?.priority.assessment_period_end.slice(0, 4)}</strong> <span className="muted small">· {CLASS_ORDER.filter((c) => counts[c]).map((c) => `${counts[c]} ${CLASS_STYLE[c].short.toLowerCase()}`).join(', ')}</span></summary>
      <p className="card__sub" style={{ margin: '10px 0' }}>The model's ranking from 20 years of storms, exposure, vulnerability and past damage. It does not depend on the simulated storm. Its exposure and vulnerability factors (B and C) feed the storm risk above, and it sets each region's standing preparation.</p>
      <div className="table-wrap">
        <table>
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
        Columns {factorIds[0]} to {factorIds[factorIds.length - 1]}, scored 0–100: {factorIds.map((f) => `${f} ${factorNames[f].name}`).join(' · ')}.
      </p>
    </details>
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

/** Postel's Law: one click exports the storm ranking in a format any tool reads. */
function exportCsv(s: StormRisk, byId: Map<string, RegionView>) {
  const head = ['storm', 'storm_rank', 'region_psgc', 'region_name', 'risk_score', 'risk_level', 'wind_felt_kph', 'hours_at_storm_force', 'similar_past_storms_that_hit', 'part_wind', 'part_duration', 'part_past_storms', 'people_at_risk', 'long_run_rank', 'long_run_class'];
  const rows = s.ranked.map((r) => {
    const v = byId.get(r.psgc);
    return [s.name, r.rank, r.psgc, v?.priority.region_name, r.score, r.level, r.feltWindKph, r.galeHours, r.pastHits.length, r.parts.wind, r.parts.duration, r.parts.analogs, r.parts.vulnerability, v?.priority.priority_rank, v?.priority.priority_classification];
  });
  const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `storm_priorities_${s.name.replace(/\W+/g, '_').toLowerCase()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
