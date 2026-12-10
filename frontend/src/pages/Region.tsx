/**
 * Region profile: one region's result from the backend, read top to bottom like a story.
 *
 * 0. First: what the active simulated storm (storm bar, sim/activeStorm.ts) means for this region:
 *    its storm risk, rank and what drives it (the map's Region risk, regionRisk.ts). Pre-emptive: the
 *    region's long-run priority below is background.
 *
 * Layout and the UX laws behind it:
 * 1. Header with the region picker beside the title (Proximity: the control sits next to what it changes).
 * 2. Summary panel: score gauge, class, rank among all regions and how far that rank can move, in one
 *    card (Common Region), with a one-line plain reading first (Serial Position: the answer comes first).
 *    The selected region is the only saturated dot on the rank strip (Von Restorff).
 * 2b. "What this region needs": the tier, drivers and recommended actions with lead agencies and
 *    planning figures, from the backend's decision guidance (the "so what" right after the answer).
 * 3. "How the score is built": the backend's own formula drawn as one stacked bar, factor by factor,
 *    with each factor row doubling as the legend (fewer things to match up: Miller's Law).
 * 4. Indicators, grouped under their factor (Common Region), each as a dot on a 0–100 line with every
 *    other region as a faint dot, so "how it compares" is seen rather than read (Pre-attentive processing).
 * 5. Context that is not part of the score sits below it: LGU funds over time and storms over the years.
 * Sources, methods and full tables stay in collapsed details (Progressive Disclosure / Tesler's Law).
 *
 * Every number comes from the backend. The only work done here is arithmetic the backend documents
 * (factor score × factor weight = the factor's points, see methodology.formula) and medians of
 * backend values across regions, labelled as such.
 */
import { useMemo, type CSSProperties } from 'react';
import { useDecision, useResource } from '../api/client';
import { fmtCount, fmtLead, tierFor } from '../api/decision';
import { useStormRisk } from '../sim/useStormRisk';
import { CUSTOM_ID } from '../sim/customStorm';
import { RegionNeeds } from '../components/decision';
import { CLASS_STYLE, categoryColor, CATEGORY_COLOR, fmtDay, fmtNum, fmtPhp, fmtPhpBig, fmtRaw, fmtScore, useModel, type RegionView } from '../api/model';
import type { PriorityClass } from '../api/contract.gen';
import { BackendState, ClassBadge, Empty } from '../components/ui';
import { href, navigate } from '../state/router';
import './plan.css';
import './region.css';

type Model = ReturnType<typeof useModel>;

/** One fixed colour per factor, used in every chart on this page (Similarity). Not class colours, so they never read as a priority. */
const FACTOR_COLOR: Record<string, string> = { A: '#1f56c9', B: '#0b8a7d', C: '#6d4bd1', D: '#b7791f' };
const factorColor = (id: string) => FACTOR_COLOR[id] ?? '#7a8396';

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

export default function Region({ id }: { id?: string }) {
  const m = useModel();
  const s = useStormRisk();
  const r = m.regions.find((x) => x.psgc === id) ?? null;
  return (
    <>
      <header className="page-head rp-head">
        <div>
          <span className="eyebrow">Region profile</span>
          <h1>{r ? r.priority.region_name : 'Region profiles'}</h1>
          <p>What the simulated storm means for one region, what to prepare, and its long-run priority and local funds.</p>
        </div>
        {m.regions.length > 0 && (
          <label className="field rp-pick">Region
            <select value={r?.psgc ?? ''} onChange={(e) => navigate({ page: 'area', id: e.target.value })}>
              {!r && <option value="">Choose a region…</option>}
              {[...m.regions].sort((a, b) => (s.byId.get(a.psgc)?.rank ?? 99) - (s.byId.get(b.psgc)?.rank ?? 99)).map((x) => {
                const k = s.byId.get(x.psgc)?.rank;
                return <option key={x.psgc} value={x.psgc}>{k != null ? `#${k} ` : ''}{x.priority.region_short} · {x.priority.region_name}</option>;
              })}
            </select>
          </label>
        )}
      </header>
      <BackendState {...m} onRetry={m.retry} height={420}>
        {() => r ? <Profile r={r} m={m} /> : id ? <Empty>The backend has no region with code {id}.</Empty> : <Empty>Choose a region to see its profile.</Empty>}
      </BackendState>
    </>
  );
}

function Profile({ r, m }: { r: RegionView; m: Model }) {
  return (
    <div className="rp">
      <StormSummary psgc={r.psgc} />
      <Needs psgc={r.psgc} />
      <h2 className="rp-section-h">Long-run typhoon priority (background)</h2>
      <Summary r={r} m={m} />
      <Build r={r} m={m} />
      <Indicators r={r} m={m} />
      <div className="rp-context">
        <Funding r={r} m={m} />
        <Storms psgc={r.psgc} />
      </div>
    </div>
  );
}

/* ---------- 0. what the simulated storm means here ---------- */

function StormSummary({ psgc }: { psgc: string }) {
  const s = useStormRisk();
  const r = s.byId.get(psgc);
  const row = s.view?.regions.find((x) => x.region_psgc === psgc);
  if (s.status === 'none') return <section className="card rp-storm"><p>No custom storm plotted yet. <a href={href({ page: 'home', storm: CUSTOM_ID })}>Plot one on the map</a> or pick a storm above.</p></section>;
  if (!r) return <section className="card rp-storm" aria-busy="true"><p className="muted">Working out this storm's risk…</p></section>;
  const n = s.ranked.length;
  const parts = [
    ['Wind felt', r.parts.wind, r.feltWindKph >= 39 ? `${r.feltWindKph} km/h at most` : 'little wind'],
    ['Hours at storm force', r.parts.duration, `${Math.round(r.galeHours)} h at 89 km/h or more`],
    ['Similar past storms', r.parts.analogs, `${r.pastHits.length} of ${s.view?.analogs.length ?? 0} came within 100 km`],
    ['People at risk', r.parts.vulnerability, 'exposure and vulnerability (factors B and C)'],
  ] as const;
  return (
    <section className="card rp-storm" aria-labelledby="storm-h" style={{ borderTop: `6px solid ${r.color}` }}>
      <div className="rp-storm__top">
        <div>
          <span className="eyebrow">For {s.name} · simulated</span>
          <h2 id="storm-h"><span className="risk-badge" style={{ background: r.color }}>{r.level} risk</span> <strong>{r.score.toFixed(0)}</strong><small> / 100</small></h2>
          <p className="rp-reading">{r.rank === 1 ? 'The region most at risk' : `#${r.rank} most at risk`} of {n} from this storm. {row?.hours_after_t0 != null ? `The centre comes within 100 km in ${fmtLead(row.hours_after_t0)}.` : `The centre passes ${r.minDistanceKm} km away at its closest.`}</p>
        </div>
        <a className="btn" href={href({ page: 'plan', focus: psgc })}>See its tasks in the action plan</a>
      </div>
      <ul className="rp-storm__parts">
        {parts.map(([k, v, note]) => (
          <li key={k}>
            <span>{k}</span>
            <span className="plan-rank__bar" aria-hidden="true"><b style={{ width: `${v}%`, background: r.color }} /></span>
            <strong>{v}</strong>
            <small className="muted">{note}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- 1b. what this region needs (decision guidance, risk/decision.py) ---------- */

/** Right after the summary (Serial Position: the answer, then what to do about it, then why). */
function Needs({ psgc }: { psgc: string }) {
  const d = useDecision();
  const s = useStormRisk();
  const need = d.data?.regions.find((x) => x.region_psgc === psgc);
  if (d.status !== 'ready' || !need || !d.data) return null;
  const p = need.planning;
  const risk = s.byId.get(psgc);
  const tier = risk ? tierFor(d.data, risk.score) : null;
  return (
    <section className="card rp-needs" aria-labelledby="needs-h">
      <div className="card__head">
        <div>
          <h2 id="needs-h">What this region needs</h2>
          <p className="card__sub">{tier ? <><strong>{tier.label} for {s.name}.</strong> {tier.text} </> : null}Actions follow from what drives the region's risk (factors scoring {d.data.rules.driver_min_score} or more). Advisory: decisions stay with the regional council and LGUs.</p>
        </div>
      </div>
      <div className="rp-needs__grid">
        <RegionNeeds r={need} guide={d.data} limit={need.actions.length} />
        <dl className="ds-figs rp-needs__figs">
          <div><dt>Families (PSA {p.family_reference_year ?? ''})</dt><dd>{fmtCount(p.families)}</dd></div>
          <div><dt>Near typhoon paths, average year</dt><dd>{fmtCount(p.families_near_typhoons_per_year)}</dd></div>
          <div><dt>Poor families</dt><dd>{fmtCount(p.poor_families)}</dd></div>
          <div><dt>Households in weak housing</dt><dd>{fmtCount(p.households_weak_housing)}</dd></div>
        </dl>
      </div>
    </section>
  );
}

/* ---------- 1. summary ---------- */

/** Thresholds from the backend, as [class, from] pairs sorted low to high. */
function classBands(m: Model): { cls: PriorityClass; from: number; to: number }[] {
  const t = Object.entries(m.methodology?.thresholds ?? {}).map(([cls, from]) => ({ cls: cls as PriorityClass, from })).sort((a, b) => a.from - b.from);
  return t.map((b, i) => ({ ...b, to: t[i + 1]?.from ?? 100 }));
}

function Summary({ r, m }: { r: RegionView; m: Model }) {
  const p = r.priority;
  const style = CLASS_STYLE[p.priority_classification];
  const ranked = m.regions.filter((x) => x.priority.priority_rank != null);
  const n = ranked.length;
  const reading = p.priority_rank == null
    ? `Not ranked yet: the backend is missing data for ${p.insufficient_factors.length === 1 ? 'one factor' : `${p.insufficient_factors.length} factors`}.`
    : `${p.priority_rank === 1 ? 'The most urgent' : `#${p.priority_rank} most urgent`} of ${n} regions, in the ${p.priority_classification} group.`;
  return (
    <section className="card rp-summary" aria-labelledby="sum-h">
      <h2 id="sum-h" className="sr-only">Summary</h2>
      <Gauge score={p.priority_score} color={style.color} bands={classBands(m)}
        range={p.priority_score == null ? [p.score_if_missing_factors_lowest, p.score_if_missing_factors_highest] : null} />
      <div className="rp-summary__body">
        <div className="rp-summary__top">
          <ClassBadge value={p.priority_classification} />
          <span className={`rp-chip ${p.calculation_status === 'definitive' ? '' : 'rp-chip--warn'}`}>{p.calculation_status === 'definitive' ? 'All data in' : `${fmtNum(p.data_completeness_pct)}% of data in`}</span>
          {p.method_sensitive != null && <span className={`rp-chip ${p.method_sensitive ? 'rp-chip--warn' : ''}`}>{p.method_sensitive ? 'Rank sensitive to method' : 'Rank stable across methods'}</span>}
        </div>
        <p className="rp-reading">{reading}</p>
        {p.priority_rank != null && <RankStrip r={r} ranked={ranked} />}
        {p.warnings.length > 0 && <ul className="rp-warn">{p.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      </div>
    </section>
  );
}

/** Half-circle gauge: class bands as a thin outer ring, the score as the thick arc. */
function Gauge({ score, color, bands, range }: { score: number | null; color: string; bands: ReturnType<typeof classBands>; range: [number, number] | null }) {
  const cx = 110, cy = 108, R = 92, Rb = 104;
  const pt = (v: number, rad: number) => {
    const a = Math.PI * (1 - Math.min(100, Math.max(0, v)) / 100);
    return `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy - rad * Math.sin(a)).toFixed(2)}`;
  };
  const arc = (a: number, b: number, rad: number) => `M ${pt(a, rad)} A ${rad} ${rad} 0 0 1 ${pt(b, rad)}`;
  const label = score == null
    ? `Priority score: none yet${range ? `, could be ${fmtScore(range[0])} to ${fmtScore(range[1])}` : ''}`
    : `Priority score ${score.toFixed(1)} of 100`;
  return (
    <figure className="rp-gauge" role="img" aria-label={label}>
      <svg viewBox="0 0 220 124" aria-hidden="true">
        <path d={arc(0, 100, R)} className="rp-gauge__track" />
        {bands.map((b) => <path key={b.cls} d={arc(b.from + 0.6, b.to - 0.6, Rb)} stroke={CLASS_STYLE[b.cls].color} className="rp-gauge__band" />)}
        {range && <path d={arc(range[0], range[1], R)} stroke={color} className="rp-gauge__range" />}
        {score != null && score > 0 && <path d={arc(0, score, R)} stroke={color} className="rp-gauge__value" />}
        {bands.filter((b) => b.from > 0).map((b) => {
          const a = Math.PI * (1 - b.from / 100);
          return <text key={b.cls} x={cx + (Rb + 10) * Math.cos(a)} y={cy - (Rb + 10) * Math.sin(a)} className="rp-gauge__tick">{b.from}</text>;
        })}
      </svg>
      <figcaption>
        <b>{fmtScore(score)}</b>
        <span>{score == null && range ? `${fmtScore(range[0])}–${fmtScore(range[1])} once data is in` : 'priority score, 0–100'}</span>
      </figcaption>
    </figure>
  );
}

/** Every ranked region as a dot in rank order; this one is large, and the bracket shows how far its rank can move. */
function RankStrip({ r, ranked }: { r: RegionView; ranked: RegionView[] }) {
  const n = ranked.length, rank = r.priority.priority_rank!, shift = r.priority.largest_rank_shift;
  const pos = (k: number) => (n === 1 ? 50 : ((k - 1) / (n - 1)) * 100);
  const lo = shift != null ? Math.max(1, rank - shift) : rank, hi = shift != null ? Math.min(n, rank + shift) : rank;
  return (
    <div className="rp-rank">
      <div className="rp-rank__label"><span>Rank among regions</span><span className="muted">{shift == null ? 'Not tested' : shift === 0 ? 'Same rank under every method tested' : `Could be #${lo}–#${hi} under other methods`}</span></div>
      <div className="rp-rank__track" style={{ ['--n' as string]: n } as CSSProperties}>
        {shift != null && shift > 0 && <span className="rp-rank__range" style={{ left: `${pos(lo)}%`, width: `${pos(hi) - pos(lo)}%` }} aria-hidden="true" />}
        {ranked.map((x) => {
          const me = x.psgc === r.psgc, k = x.priority.priority_rank!;
          return (
            <a key={x.psgc} href={href({ page: 'area', id: x.psgc })} className={`rp-rank__dot${me ? ' is-me' : ''}`} style={{ left: `${pos(k)}%`, ['--c' as string]: CLASS_STYLE[x.priority.priority_classification].color } as CSSProperties}
              aria-label={`#${k} ${x.priority.region_name}${me ? ' (this region)' : ''}`} aria-current={me ? 'page' : undefined} title={`#${k} ${x.priority.region_short} · ${fmtScore(x.priority.priority_score)}`}>
              {me && <span className="rp-rank__me">#{k}</span>}
            </a>
          );
        })}
      </div>
      <div className="rp-rank__ends muted"><span>#1 most urgent</span><span>#{n}</span></div>
    </div>
  );
}

/* ---------- 2. how the score is built ---------- */

function Build({ r, m }: { r: RegionView; m: Model }) {
  const p = r.priority;
  const parts = r.factors.map((f) => ({ f, pts: f.factor_score != null ? (f.factor_score * f.factor_weight_pct) / 100 : null }));
  const midOf = (id: string) => median(m.regions.flatMap((x) => x.factors.filter((f) => f.factor_id === id && f.factor_score != null).map((f) => f.factor_score!)));
  return (
    <section className="card" aria-labelledby="build-h">
      <div className="card__head">
        <div>
          <h2 id="build-h">How the score is built</h2>
          <p className="card__sub">Each factor's score times its weight gives its points. The points add up to the priority score.</p>
        </div>
        <div className="rp-total"><b>{fmtScore(p.priority_score)}</b><span>of 100</span></div>
      </div>

      <div className="rp-stack" role="img" aria-label={parts.map(({ f, pts }) => `${f.factor_name}: ${pts == null ? 'no score' : `${pts.toFixed(1)} points`}`).join('; ')}>
        {parts.map(({ f, pts }) => pts != null
          ? <span key={f.factor_id} style={{ width: `${pts}%`, background: factorColor(f.factor_id) }}><b>{f.factor_id}</b></span>
          : <span key={f.factor_id} className="rp-stack__missing" style={{ width: `${f.factor_weight_pct}%` }} title={`${f.factor_name}: no score`}><b>{f.factor_id}?</b></span>)}
      </div>
      <div className="rp-stack__scale muted" aria-hidden="true"><span>0</span><span>50</span><span>100</span></div>

      <ul className="rp-factors">
        {parts.map(({ f, pts }) => {
          const mid = midOf(f.factor_id);
          return (
            <li key={f.factor_id} style={{ ['--c' as string]: factorColor(f.factor_id) } as CSSProperties}>
              <span className="rp-key" aria-hidden="true">{f.factor_id}</span>
              <div className="rp-factors__name">
                <strong>{f.factor_name}</strong>
                <span className="small muted">Weight {fmtNum(f.factor_weight_pct, 0)}%{f.coverage_of_applicable_weight < 100 && <> · data for {fmtNum(f.coverage_of_applicable_weight)}% of it</>}
                  {f.status !== 'calculated' && <> · <span className="flag">{f.status.replace(/_/g, ' ')}</span></>}</span>
              </div>
              <div className="rp-meter" role="img" aria-label={`${f.factor_name}: ${fmtScore(f.factor_score)} of 100${mid != null ? `; middle region ${fmtScore(mid)}` : ''}`}>
                {f.factor_score != null && <b style={{ width: `${f.factor_score}%` }} />}
                {f.factor_score == null && f.factor_score_unsupported != null && <b className="is-ghost" style={{ width: `${f.factor_score_unsupported}%` }} />}
                {mid != null && <i style={{ left: `${mid}%` }} />}
              </div>
              <span className="rp-factors__score num"><strong>{fmtScore(f.factor_score)}</strong></span>
              <span className="rp-factors__pts num">{pts == null ? '—' : `+${pts.toFixed(1)}`}</span>
            </li>
          );
        })}
      </ul>
      <p className="rp-legend small muted"><span><i className="rp-legend__tick" /> middle of all regions</span><span>score 0–100, higher = more risk</span><span>right column: points added to the priority score</span></p>
    </section>
  );
}

/* ---------- 3. indicators ---------- */

function Indicators({ r, m }: { r: RegionView; m: Model }) {
  const all = useMemo(() => {
    const out = new Map<string, number[]>();
    for (const x of m.regions) for (const i of x.indicators) if (i.normalized_score != null && x.psgc !== r.psgc) out.set(i.indicator_id, [...(out.get(i.indicator_id) ?? []), i.normalized_score]);
    return out;
  }, [m.regions, r.psgc]);
  const groups = r.factors.map((f) => ({ f, items: r.indicators.filter((i) => i.factor_id === f.factor_id) })).filter((g) => g.items.length);
  return (
    <section className="card" aria-labelledby="ind-h">
      <div className="card__head">
        <div>
          <h2 id="ind-h">What was measured</h2>
          <p className="card__sub">Each measure as a dot on a 0–100 scale. Faint dots are the other regions. Further right = more risk than the others.</p>
        </div>
        <p className="rp-legend small muted" style={{ margin: 0 }}><span><i className="rp-legend__dot" /> this region</span><span><i className="rp-legend__dot is-other" /> other regions</span></p>
      </div>
      <div className="rp-ind">
        {groups.map(({ f, items }) => (
          <div key={f.factor_id} className="rp-ind__group" style={{ ['--c' as string]: factorColor(f.factor_id) } as CSSProperties}>
            <h3><span className="rp-key" aria-hidden="true">{f.factor_id}</span>{f.factor_name}</h3>
            {items.map((i) => (
              <div key={i.indicator_id} className="rp-ind__row">
                <div className="rp-ind__name">
                  <strong>{i.indicator_name}</strong>
                  <span className="small muted">{fmtRaw(i.raw_value, i.unit)}{!i.unit.includes(i.reference_period) && ` · ${i.reference_period}`}{i.direction_of_risk === 'lower_is_riskier' && ' · lower = riskier'}</span>
                  {i.availability_status !== 'available' && <span className="flag" style={{ justifySelf: 'start' }}>{i.availability_status.replace(/_/g, ' ')}</span>}
                </div>
                <div className="rp-strip" role="img" aria-label={`${i.indicator_name}: ${fmtScore(i.normalized_score)} of 100 among regions`}>
                  {(all.get(i.indicator_id) ?? []).map((v, k) => <i key={k} style={{ left: `${v}%` }} />)}
                  {i.normalized_score != null && <b style={{ left: `${i.normalized_score}%` }} />}
                </div>
                <span className="num rp-ind__score"><strong>{fmtScore(i.normalized_score)}</strong></span>
                <details className="small rp-ind__more">
                  <summary>Source and method</summary>
                  <p>{i.transformation_method}</p>
                  <p className="muted"><code>{i.source_dataset}</code> · weight {i.adjusted_weight == null ? '—' : fmtNum(i.adjusted_weight, 1)}{i.adjusted_weight != null && i.adjusted_weight !== i.original_weight && ` (was ${fmtNum(i.original_weight)})`}</p>
                  {i.warnings.length > 0 && <ul className="warnings">{i.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
                </details>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------- 4. funding (context) ---------- */

/** LGU disaster fund appropriations per family by fiscal year, against the middle region that year. */
function Funding({ r, m }: { r: RegionView; m: Model }) {
  const rows = r.funding;
  const mid = useMemo(() => new Map(rows.map((x) => [x.fiscal_year,
    median(m.regions.flatMap((y) => y.funding.filter((f) => f.fiscal_year === x.fiscal_year && f.funding_per_family_php != null).map((f) => f.funding_per_family_php!)))])), [rows, m.regions]);
  const max = Math.max(1, ...rows.map((x) => x.funding_per_family_php ?? 0), ...[...mid.values()].map((v) => v ?? 0));
  const latest = [...rows].reverse().find((x) => x.funding_per_family_php != null);
  return (
    <section className="card" aria-labelledby="fund-h">
      <div className="card__head">
        <div>
          <h2 id="fund-h">Local disaster funds per family</h2>
          <p className="card__sub">Pesos per family, by fiscal year. Context only; not part of the score.</p>
        </div>
        {latest && <div className="rp-total"><b>{fmtPhp(latest.funding_per_family_php)}</b><span>FY {latest.fiscal_year}</span></div>}
      </div>
      {!rows.length ? <Empty>The backend has no funding rows for this region.</Empty> : (
        <>
          <div className="rp-cols" role="img" aria-label={rows.map((x) => `FY ${x.fiscal_year}: ${fmtPhp(x.funding_per_family_php)}${mid.get(x.fiscal_year) != null ? `, middle region ${fmtPhp(mid.get(x.fiscal_year))}` : ''}`).join('; ')}>
            {rows.map((x) => {
              const v = x.funding_per_family_php, md = mid.get(x.fiscal_year);
              return (
                <div key={x.fiscal_year} className="rp-cols__col" title={x.warnings.join('\n') || undefined}>
                  <div className="rp-cols__plot">
                    {v != null && <b className={x.relatively_low_funded ? 'is-low' : ''} style={{ height: `${(v / max) * 100}%` }} />}
                    {md != null && <i style={{ bottom: `${(md / max) * 100}%` }} />}
                  </div>
                  <span className="rp-cols__x">{String(x.fiscal_year).slice(2)}</span>
                </div>
              );
            })}
          </div>
          <p className="rp-legend small muted"><span><i className="rp-legend__sq" /> this region</span>{rows.some((x) => x.relatively_low_funded) && <span><i className="rp-legend__sq is-low" /> lowest third that year</span>}<span><i className="rp-legend__tick is-h" /> middle of all regions</span><span>'18 = FY 2018</span></p>
          <details style={{ marginTop: 'var(--s3)' }}>
            <summary>Totals, LGUs reporting and notes</summary>
            <div className="table-wrap">
              <table>
                <thead><tr><th>FY</th><th className="num">Per family</th><th className="num">Approved</th><th className="num">Per exposed family</th><th className="num">LGUs</th><th>Status</th></tr></thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.fiscal_year}>
                      <td>{x.fiscal_year}</td>
                      <td className="num">{fmtPhp(x.funding_per_family_php)}</td>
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
            <p className="small muted">"Lowest third" means the bottom third of regions that year. It does not show need or a funding gap.</p>
          </details>
        </>
      )}
    </section>
  );
}

/* ---------- 5. storms (context) ---------- */

const CAT_ORDER = ['STY', 'TY', 'STS', 'TS', 'TD'];

/** Storms whose centre crossed this region (storms_index.crossed_regions), as a year-by-year column chart and a short list. */
function Storms({ psgc }: { psgc: string }) {
  const idx = useResource('/api/storms');
  const crossed = useMemo(() => (idx.data?.storms ?? []).filter((s) => s.crossed_regions.includes(psgc)), [idx.data, psgc]);
  const strongest = useMemo(() => [...crossed].sort((a, b) => (b.peak_wind_kph ?? -1) - (a.peak_wind_kph ?? -1)).slice(0, 6), [crossed]);
  return (
    <section className="card" aria-labelledby="st-h">
      <div className="card__head">
        <div>
          <h2 id="st-h">Storms that crossed this region</h2>
          <p className="card__sub">Storms whose centre passed over the region, by year and strength.</p>
        </div>
        {idx.data && <div className="rp-total"><b>{crossed.length}</b><span>{idx.data.seasons.join('–')}</span></div>}
      </div>
      <BackendState {...idx} onRetry={idx.retry} height={160}>
        {() => {
          const [y0, y1] = [idx.data!.seasons[0], idx.data!.seasons[idx.data!.seasons.length - 1]];
          if (!crossed.length) return <Empty>No storm in the backend's storm data ({y0}–{y1}) crossed this region.</Empty>;
          const years = Array.from({ length: y1 - y0 + 1 }, (_, k) => y0 + k);
          const byYear = new Map<number, string[]>();
          for (const s of crossed) byYear.set(s.season, [...(byYear.get(s.season) ?? []), s.peak_category ?? '']);
          const top = Math.max(1, ...[...byYear.values()].map((v) => v.length));
          const cats = CAT_ORDER.filter((c) => crossed.some((s) => s.peak_category === c));
          return (
            <>
              <div className="rp-years" role="img" aria-label={`${crossed.length} storms from ${y0} to ${y1}; most in one year: ${top}`} style={{ ['--top' as string]: top } as CSSProperties}>
                {years.map((y) => {
                  const list = (byYear.get(y) ?? []).sort((a, b) => CAT_ORDER.indexOf(b) - CAT_ORDER.indexOf(a));
                  return (
                    <span key={y} className="rp-years__col" title={`${y}: ${list.length} storm${list.length === 1 ? '' : 's'}`}>
                      {list.map((c, k) => <i key={k} style={{ background: categoryColor(c) }} />)}
                    </span>
                  );
                })}
              </div>
              <div className="rp-years__axis muted" aria-hidden="true"><span>{y0}</span><span>{Math.round((y0 + y1) / 2)}</span><span>{y1}</span></div>
              <p className="rp-legend small muted">{cats.map((c) => <span key={c}><i className="rp-legend__sq" style={{ background: CATEGORY_COLOR[c] }} /> {c}</span>)}<span>one block = one storm</span></p>
              <h3 className="rp-sub">Strongest</h3>
              <ul className="storm-list">
                {strongest.map((s) => (
                  <li key={s.sid}>
                    <a href={href({ page: 'home', storm: s.sid })}>
                      <span className="storm-list__cat" style={{ background: categoryColor(s.peak_category) }}>{s.peak_category ?? '—'}</span>
                      <strong>{s.local_name ? `${s.local_name} (${s.name ?? 'unnamed'})` : s.name ?? 'Unnamed'}</strong>
                      <span className="muted small">{fmtDay(s.start)} · {s.peak_wind_kph != null ? `${s.peak_wind_kph} km/h` : 'no wind data'}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </>
          );
        }}
      </BackendState>
    </section>
  );
}
