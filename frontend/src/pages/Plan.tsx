/**
 * Action plan: the decision this tool exists for, between storms. "Where should we prepare first,
 * and for what?" Each region gets a tier, the factors that drive its risk, the actions those point
 * to with the lead agencies and legal basis, planning figures in families, its funding status and how
 * sure the ranking is. All of it comes from /api/decision (risk/decision.py); nothing is re-scored.
 *
 * Patterns from operational decision tools (INFORM, IFRC early action protocols, PDC DisasterAWARE):
 * - The decision question and its users lead the page, not the data.
 * - Triage lanes (act first / plan this season / maintain / fill the data gap), so the order of work
 *   is visible before any number is read (Hick's Law: four groups, not 18 rows).
 * - A role filter: each agency sees its own tasks, with its tags highlighted wherever it leads.
 * - Every recommendation carries who, why (the driver and its score), the legal basis and the
 *   confidence; people in families, not index points.
 * - Trade-offs: pick up to three regions to compare side by side (which gets the stock first?).
 * - Hand-off: export the task list as CSV, or print it for a council meeting.
 */
import { useEffect, useMemo, useState } from 'react';
import { useDecision } from '../api/client';
import type { DecisionRegion } from '../api/contract.gen';
import { CLASS_STYLE, fmtDate } from '../api/model';
import { ActionItem, ConfidenceTag, DriverChips } from '../components/decision';
import { fmtCount, type Guide } from '../api/decision';
import { BackendState, ClassBadge, PageHead, SourceBadge, Takeaway } from '../components/ui';
import { href, navigate } from '../state/router';
import './plan.css';

const LANES = ['act-first', 'plan', 'maintain', 'data-gap'] as const;

export default function Plan({ agency, focus }: { agency?: string; focus?: string }) {
  const d = useDecision();
  return (
    <>
      <PageHead eyebrow="Action plan · between storms" title="Where to prepare first, and for what"
        intro={<>For disaster councils, OCD, DSWD, DPWH, DHSUD and local governments. Each region's recommended actions follow from what drives its risk. They are advisory: the decision stays with you. <a href={href({ page: 'method' })}>How the ranking is made</a></>} />
      <BackendState {...d} onRetry={d.retry} height={520}>
        {() => <Body g={d.data!} agency={agency ?? null} focus={focus ?? null} />}
      </BackendState>
    </>
  );
}

function Body({ g, agency, focus }: { g: Guide; agency: string | null; focus: string | null }) {
  const [open, setOpen] = useState<string | null>(focus);
  // regions picked to weigh against each other (up to three): the trade-off view
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-3)));
  useEffect(() => {
    if (!focus) return;
    setOpen(focus);
    requestAnimationFrame(() => document.getElementById(`plan-${focus}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [focus]);

  // agencies that lead or join at least one action, most involved first
  const involved = useMemo(() => {
    const n = new Map<string, number>();
    for (const r of g.regions) for (const a of r.actions) for (const id of a.agencies) n.set(id, (n.get(id) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  }, [g]);
  const mine = (r: DecisionRegion) => (agency ? r.actions.filter((a) => (a.agencies as string[]).includes(agency)) : r.actions);
  const lanes = LANES.map((id) => ({ id, rows: g.regions.filter((r) => r.tier.id === id && (!agency || mine(r).length)) }));
  const first = g.regions.filter((r) => r.tier.id === 'act-first');
  const watch = g.regions.filter((r) => r.vulnerability_watch);
  const gaps = g.regions.filter((r) => r.funding.gap_flag);
  const tasks = g.regions.reduce((n, r) => n + mine(r).length, 0);
  // the drivers every act-first region shares, strongest first
  const shared = first.length ? first[0].drivers.filter((d) => first.every((r) => r.drivers.some((x) => x.factor_id === d.factor_id))).map((d) => d.name) : [];
  const regionsWithTasks = g.regions.filter((r) => mine(r).length).length;

  return (
    <>
      <Takeaway meta={<>
        <SourceBadge>Model {g.model_version} · computed {fmtDate(g.calculation_timestamp)}</SourceBadge>
        <span>Ranking confidence: {first.map((r) => `${r.region_short} ${r.confidence.level.toLowerCase()}`).join(', ')}</span>
      </>}>
        {agency
          ? <><strong>{agencyLabel(g, agency)}</strong> leads or joins {tasks} action{tasks === 1 ? '' : 's'} in {regionsWithTasks} region{regionsWithTasks === 1 ? '' : 's'}{first.some((r) => mine(r).length) ? <>, starting with {first.filter((r) => mine(r).length).map((r) => r.region_short).join(' and ')}</> : null}.</>
          : <>Act first in <strong>{first.map((r) => r.region_short).join(' and ')}</strong>{shared.length ? <>, where {joinWords(shared.map((x) => x.toLowerCase()))} all score high</> : null}. Start with {lowerFirst(first[0]?.actions[0]?.title ?? '')} and {lowerFirst(first[0]?.actions[1]?.title ?? '')}.
            {watch.length > 0 && <> Keep watch on {watch.map((r) => r.region_short).join(' and ')}, where vulnerability is high despite a lower score.</>}</>}
      </Takeaway>

      <div className="plan-bar no-print" role="group" aria-label="Show actions for">
        <label className="field plan-bar__agency">
          <span>Show actions for</span>
          <select value={agency ?? ''} onChange={(e) => navigate({ page: 'plan', agency: e.target.value || undefined })}>
            <option value="">All agencies</option>
            {involved.map((id) => <option key={id} value={id}>{id} · {agencyLabel(g, id)}</option>)}
          </select>
        </label>
        <div className="plan-bar__stats" aria-live="polite">
          <span><b>{first.length}</b> act first</span>
          <span><b>{g.regions.filter((r) => r.tier.id === 'plan').length}</b> plan this season</span>
          <span><b>{watch.length}</b> on vulnerability watch</span>
          <span><b>{gaps.length}</b> with a funding gap</span>
        </div>
        <div className="plan-bar__out">
          <button className="btn" onClick={() => exportCsv(g, agency)}>Export tasks (CSV)</button>
          <button className="btn" onClick={() => window.print()}>Print</button>
        </div>
      </div>

      {picked.length > 0 && <Compare g={g} ids={picked} onRemove={toggle} />}

      {lanes.filter((l) => l.rows.length).map((l) => (
        <section key={l.id} className={`plan-lane plan-lane--${l.id}`} aria-labelledby={`lane-${l.id}`}>
          <header className="plan-lane__head">
            <h2 id={`lane-${l.id}`}>{l.rows[0].tier.label} <span className="muted">· {l.rows.length} region{l.rows.length === 1 ? '' : 's'}</span></h2>
            <p>{l.rows[0].tier.text}</p>
          </header>
          <div className="plan-grid">
            {l.rows.map((r) => <RegionCard key={r.region_psgc} r={r} g={g} agency={agency} actions={mine(r)} open={open === r.region_psgc} onToggle={(v) => setOpen(v ? r.region_psgc : null)} picked={picked.includes(r.region_psgc)} onPick={() => toggle(r.region_psgc)} />)}
          </div>
        </section>
      ))}

      <details className="card plan-rules">
        <summary><strong>How these recommendations are made</strong></summary>
        <ul>{g.rules.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        <p className="small muted">{g.disclaimer}</p>
      </details>
    </>
  );
}

function RegionCard({ r, g, agency, actions, open, onToggle, picked, onPick }: {
  r: DecisionRegion; g: Guide; agency: string | null; actions: DecisionRegion['actions']; open: boolean; onToggle: (v: boolean) => void;
  picked: boolean; onPick: () => void;
}) {
  const style = CLASS_STYLE[r.priority_classification];
  const p = r.planning, f = r.funding;
  const top = actions.slice(0, 2), rest = actions.slice(2);
  return (
    <article id={`plan-${r.region_psgc}`} className={`card plan-card${r.tier.id === 'act-first' ? ' plan-card--first' : ''}`} aria-labelledby={`pc-${r.region_psgc}`}>
      <header className="plan-card__head">
        <span className="rank" style={{ background: style.color, color: style.ink }} aria-label={r.priority_rank ? `Rank ${r.priority_rank}` : 'Not ranked'}>{r.priority_rank ?? '–'}</span>
        <div>
          <h3 id={`pc-${r.region_psgc}`}><a href={href({ page: 'area', id: r.region_psgc })}>{r.region_short}</a></h3>
          <span className="small muted">{r.region_name}</span>
        </div>
        <button type="button" className={`plan-pick no-print${picked ? ' is-on' : ''}`} aria-pressed={picked} onClick={onPick} title="Compare this region with others">{picked ? '✓ Comparing' : '+ Compare'}</button>
        <div className="plan-card__tags">
          <ClassBadge value={r.priority_classification} short />
          <ConfidenceTag c={r.confidence} />
          {r.vulnerability_watch && <span className="ds-watch">Vulnerability watch</span>}
        </div>
      </header>

      <div className="plan-card__why"><span className="plan-k">Why</span><DriverChips r={r} /></div>

      <div>
        <span className="plan-k">{agency ? `${agency} tasks` : 'Do first'}</span>
        <ol className="ds-actions">{top.map((a) => <ActionItem key={a.id} a={a} guide={g} active={agency} />)}</ol>
        {rest.length > 0 && (
          <details className="plan-more" open={open} onToggle={(e) => onToggle((e.target as HTMLDetailsElement).open)}>
            <summary>{rest.length} more action{rest.length === 1 ? '' : 's'}</summary>
            <ol className="ds-actions" start={3}>{rest.map((a) => <ActionItem key={a.id} a={a} guide={g} active={agency} />)}</ol>
          </details>
        )}
      </div>
      {r.watch_text && <p className="ds-watch-text">{r.watch_text}</p>}

      <dl className="ds-figs">
        <div><dt>Families</dt><dd>{fmtCount(p.families)}</dd></div>
        <div title="Families within 50 km of a typhoon's centre in an average year (B1)"><dt>Near typhoon paths / yr</dt><dd>{fmtCount(p.families_near_typhoons_per_year)}</dd></div>
        <div><dt>Poor families</dt><dd>{fmtCount(p.poor_families)}</dd></div>
        <div><dt>Weak-housing households</dt><dd>{fmtCount(p.households_weak_housing)}</dd></div>
        <div className={f.gap_flag ? 'is-flag' : undefined} title={f.rank_lowest_first ? `${ordinal(f.rank_lowest_first)} lowest of ${f.regions_compared} regions` : undefined}>
          <dt>LGU funds / family, FY {f.fiscal_year}</dt><dd>{f.per_family_php == null ? '–' : `₱${f.per_family_php.toLocaleString('en-PH')}`}{f.gap_flag && <small> lowest third</small>}</dd>
        </div>
      </dl>
      <p className="plan-card__foot small muted">{r.confidence.text} Planning figures size preparation; they are not forecasts of people affected.</p>
    </article>
  );
}

const agencyLabel = (g: Guide, id: string) => g.agencies.find((a) => a.id === id)?.name ?? id;
const joinWords = (w: string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`);
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'].at(n % 10) ?? 'th'}`;

/** The task list, one row per region × action, for a council's own tracker. */
function exportCsv(g: Guide, agency: string | null) {
  const head = ['priority_rank', 'region', 'tier', 'confidence', 'action', 'detail', 'lead_agency', 'other_agencies', 'legal_basis', 'driver', 'driver_score', 'families', 'poor_families', 'weak_housing_households', 'funds_per_family_php', 'funding_gap'];
  const rows = g.regions.flatMap((r) => r.actions.filter((a) => !agency || (a.agencies as string[]).includes(agency)).map((a) => [
    r.priority_rank, r.region_name, r.tier.label, r.confidence.level, a.title, a.detail, a.agencies[0], a.agencies.slice(1).join('; '), a.basis,
    a.driver, a.driver_score, r.planning.families, r.planning.poor_families, r.planning.households_weak_housing, r.funding.per_family_php, r.funding.gap_flag]));
  const csv = [head, ...rows].map((x) => x.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = agency ? `taaap_action_plan_${agency}.csv` : 'taaap_action_plan.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}


/** Side by side: the figures a planner weighs when two regions compete for the same stock or team. */
function Compare({ g, ids, onRemove }: { g: Guide; ids: string[]; onRemove: (id: string) => void }) {
  const rows = ids.map((id) => g.regions.find((r) => r.region_psgc === id)!).filter(Boolean);
  const peso = (n: number | null) => (n == null ? '–' : `₱${n.toLocaleString('en-PH')}`);
  const line: [string, (r: DecisionRegion) => React.ReactNode][] = [
    ['Rank · class', (r) => <>{r.priority_rank ?? '–'} · <ClassBadge value={r.priority_classification} short /></>],
    ['Tier', (r) => r.tier.label],
    ['Confidence', (r) => <ConfidenceTag c={r.confidence} />],
    ['What drives it', (r) => <DriverChips r={r} />],
    ['Do first', (r) => r.actions[0]?.title ?? '–'],
    ['Families', (r) => fmtCount(r.planning.families)],
    ['Near typhoon paths / yr', (r) => fmtCount(r.planning.families_near_typhoons_per_year)],
    ['Poor families', (r) => fmtCount(r.planning.poor_families)],
    ['Weak-housing households', (r) => fmtCount(r.planning.households_weak_housing)],
    [`LGU funds / family, FY ${rows[0]?.funding.fiscal_year ?? ''}`, (r) => <>{peso(r.funding.per_family_php)}{r.funding.gap_flag && <span className="flag" style={{ marginLeft: 6 }}>lowest third</span>}</>],
  ];
  return (
    <section className="card plan-compare" aria-labelledby="cmp-h">
      <div className="card__head">
        <div>
          <h2 id="cmp-h">Compare {rows.map((r) => r.region_short).join(' · ')}</h2>
          <p className="card__sub">{rows.length < 2 ? 'Pick one or two more regions with + Compare.' : 'Weigh the regions side by side before deciding where stock, teams or funds go first.'}</p>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th />{rows.map((r) => <th key={r.region_psgc}>{r.region_short} <button type="button" className="btn btn--ghost plan-compare__x" onClick={() => onRemove(r.region_psgc)} aria-label={`Remove ${r.region_short} from the comparison`}>×</button></th>)}</tr></thead>
          <tbody>{line.map(([k, f]) => <tr key={k}><th scope="row">{k}</th>{rows.map((r) => <td key={r.region_psgc}>{f(r)}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </section>
  );
}
