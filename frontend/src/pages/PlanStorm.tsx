/**
 * Action plan for the active simulated storm: "this storm is coming: which regions need us first,
 * what must be done, by when, and who leads?"
 *
 * The order follows the storm, not history: each region's storm risk is the map's Region risk
 * (regionRisk.ts: the wind the region feels, hours at storm force and what similar past storms did
 * there, scaled by the region's exposure and vulnerability), triaged by the backend's storm tiers
 * (risk/decision.py STORM_TIERS). Deadlines are the backend's storm action windows counted back from
 * when the centre first comes within 100 km of each region. The long-run priority shows only as
 * context (how far this storm moves a region up), and each region's driver-based preparation
 * (risk/decision.py) is listed for the regions at risk.
 */
import { useMemo } from 'react';
import type { DecisionRegion } from '../api/contract.gen';
import { fmtDue, fmtLead, stormPlan, tierFor, type Guide, type RegionPlan } from '../api/decision';
import type { SimView } from '../api/model';
import { AgencyTags } from '../components/decision';
import { PlanToolbar } from '../components/PlanToolbar';
import { BackendState, Takeaway } from '../components/ui';
import { CUSTOM_ID } from '../sim/customStorm';
import { RISK_LEVELS, type RegionRisk } from '../sim/regionRisk';
import { useStormRisk } from '../sim/useStormRisk';
import { href } from '../state/router';

type Risk = RegionRisk & { rank: number };
type Row = SimView['regions'][number];
interface Entry { risk: Risk; name: string; row: Row | undefined; g: DecisionRegion | undefined; plan: RegionPlan | undefined; tier: Guide['storm_tiers'][number] }

export function StormPlan({ g, agency }: { g: Guide; agency: string | null }) {
  const s = useStormRisk();
  if (s.status === 'none') return <p className="card">No custom storm has been plotted in this browser yet. <a href={href({ page: 'home', storm: CUSTOM_ID })}>Plot one on the map</a>, or pick Amihan or Bagwis above.</p>;
  return (
    <BackendState status={s.status === 'ready' ? 'ready' : s.status === 'error' ? 'error' : 'loading'} error={s.error} onRetry={s.retry} height={420}>
      {() => <Body g={g} view={s.view!} name={s.name} ranked={s.ranked} agency={agency} />}
    </BackendState>
  );
}

function Body({ g, view, name, ranked, agency }: { g: Guide; view: SimView; name: string; ranked: Risk[]; agency: string | null }) {
  const byCode = useMemo(() => new Map(g.regions.map((r) => [r.region_psgc, r])), [g]);
  const rows = useMemo(() => new Map(view.regions.map((r) => [r.region_psgc, r])), [view.regions]);
  // deadlines as they stand at the advisory (T0)
  const plans = useMemo(() => new Map(stormPlan(g, view.regions, 0).map((p) => [p.region.region_psgc, p])), [g, view.regions]);
  const entries: Entry[] = ranked.map((risk) => ({
    risk, name: byCode.get(risk.psgc)?.region_short ?? risk.psgc, row: rows.get(risk.psgc), g: byCode.get(risk.psgc), plan: plans.get(risk.psgc), tier: tierFor(g, risk.score),
  }));
  const inTier = (id: string) => entries.filter((e) => e.tier.id === id);
  const now = inTier('act-now'), prepare = inTier('prepare'), outside = inTier('outside');
  const shown = entries.filter((e) => e.tier.id !== 'outside');
  const firstHit = entries.filter((e) => e.row?.hours_after_t0 != null).sort((a, b) => a.row!.hours_after_t0! - b.row!.hours_after_t0!)[0];
  const lead = now.length ? now : prepare;
  const agencies = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of plans.values()) for (const w of p.windows) for (const a of w.actions) for (const id of a.agencies) n.set(id, (n.get(id) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  }, [plans]);

  return (
    <>
      <Takeaway meta={<span className="plan-simtag">Simulated · not a PAGASA forecast</span>}>
        {lead.length
          ? <>For {name}, {now.length ? 'act now in' : 'prepare'} <strong>{joinWords(lead.map((e) => e.name))}</strong>.</>
          : <>{name} puts no region at moderate or higher risk. Monitor the regions near its track.</>}
        {firstHit && <> First impact: {firstHit.name} in {fmtLead(firstHit.row!.hours_after_t0!)}.</>}
      </Takeaway>

      <PlanToolbar g={g} agency={agency} agencies={agencies} onExport={() => exportCsv(entries, name, agency)} />

      <section className="card plan-section" aria-labelledby="st-rank">
        <div className="plan-section__head">
          <div>
            <h2 id="st-rank">1. Who is at most risk</h2>
            <p className="card__sub">Ranked by this storm's risk to each region: the wind it brings, how long it stays, what similar past storms did there, and how exposed and vulnerable the people are.</p>
          </div>
          <Legend />
        </div>
        <div className="table-wrap">
          <table className="plan-rank rank-cards">
            <thead><tr><th className="num">#</th><th>Region</th><th>Storm risk</th><th>Reached</th><th>Long-run rank</th><th>What drives it</th></tr></thead>
            <tbody>{shown.map((e) => <RankRow key={e.risk.psgc} e={e} />)}</tbody>
          </table>
        </div>
        {outside.length > 0 && (
          <p className="small muted plan-section__foot">
            Barely reached ({outside.length}): {outside.map((e) => e.name).join(', ')}. Keep normal readiness and support the regions above.
          </p>
        )}
      </section>

      <Timeline entries={entries} g={g} agency={agency} />
      <Prep entries={[...now, ...prepare]} g={g} agency={agency} />

      <details className="card plan-rules">
        <summary><strong>How the ranking and deadlines are made</strong></summary>
        <ul>
          <li>Storm risk (0–100) is the same score the map shows when the storm is played. Hazard = 50% the strongest wind the region feels (from the storm's intensity and size), 20% hours at storm force (89 km/h or more) and 30% what the most similar past storms did there. The score is the hazard × (0.6 + 0.4 × the region's exposure and vulnerability).</li>
          <li>Very high 60+, High 40–60: act now. Moderate 20–40: prepare. Low: monitor; below 1 the storm barely reaches the region.</li>
          <li>Deadlines count back 72, 48, 24 and 12 h from when the centre first comes within 100 km of the region, from the advisory (T0).</li>
          <li>Long-run rank is the model's 2006–2025 priority. It sets each region's background preparation, not the order here.</li>
        </ul>
        <p className="small muted">{view.disclaimer} {g.disclaimer}</p>
      </details>
    </>
  );
}

function Legend() {
  return (
    <ul className="plan-legend" aria-label="Risk levels">
      {RISK_LEVELS.map((l) => <li key={l.level}><i style={{ background: l.color }} />{l.level}</li>)}
    </ul>
  );
}

function RankRow({ e }: { e: Entry }) {
  const { risk: s, row } = e;
  const base = e.g?.priority_rank ?? null;
  const moved = base != null ? base - s.rank : 0;
  const parts = [['strong wind', s.parts.wind], ['long exposure', s.parts.duration], ['past storms hit it', s.parts.analogs], ['vulnerable people', s.parts.vulnerability]] as const;
  const why = [...parts].sort((a, b) => b[1] - a[1]).filter(([, v]) => v >= 40).slice(0, 3).map(([k]) => k);
  return (
    <tr id={`plan-${s.psgc}`}>
      <td className="num rc-rank"><span className="plan-rank__n" style={{ background: s.color, color: '#1b1b1b' }}>{s.rank}</span></td>
      <td className="rc-name">
        <a href={href({ page: 'area', id: s.psgc })}><strong>{e.name}</strong></a>
        <small className="plan-rank__sub">{row?.crossed ? 'Direct hit' : row?.within_100km ? 'Within 100 km' : row?.in_cone ? 'In the forecast cone' : `${s.minDistanceKm} km from the centre`} · {e.tier.label}</small>
      </td>
      <td className="rc-score">
        <span className="plan-rank__bar" aria-hidden="true"><b style={{ width: `${s.score}%`, background: s.color }} /></span>
        <span className="plan-rank__score"><strong>{s.score.toFixed(0)}</strong> {s.level}</span>
      </td>
      <td className="rc-fact" data-label="Reached">{row?.hours_after_t0 != null ? `in ${fmtLead(row.hours_after_t0)}` : <span className="muted">not within 100 km</span>}</td>
      <td className="rc-fact" data-label="Long-run rank">{base != null ? <>{ordinal(base)}{moved >= 3 && <span className="plan-rank__up" title={`Up ${moved} places for this storm`}>▲ {moved}</span>}</> : <span className="muted">–</span>}</td>
      <td className="small rc-fact rc-wide" data-label="What drives it">{why.length ? cap(why.join(', ')) : <span className="muted">wind up to {s.feltWindKph} km/h</span>}</td>
    </tr>
  );
}

/** One timeline for every region: actions grouped by deadline, each listed once with the regions it applies to. */
function Timeline({ entries, g, agency }: { entries: Entry[]; g: Guide; agency: string | null }) {
  const BUCKETS = [
    { id: 'now', label: 'Do now', sub: 'Already due when the advisory came', test: (h: number) => h <= 0 },
    { id: '12', label: 'Within 12 hours', sub: '', test: (h: number) => h > 0 && h <= 12 },
    { id: '24', label: 'Within 24 hours', sub: '', test: (h: number) => h > 12 && h <= 24 },
    { id: 'later', label: 'Later', sub: 'More than a day away', test: (h: number) => h > 24 },
  ];
  type Item = { id: string; title: string; agencies: string[]; regions: { name: string; due: number }[] };
  const groups = BUCKETS.map((b) => {
    const items = new Map<string, Item>();
    for (const e of entries) for (const w of e.plan?.windows ?? []) {
      if (!b.test(w.due)) continue;
      for (const a of w.actions) {
        if (agency && !a.agencies.includes(agency)) continue;
        const it = items.get(a.id) ?? { id: a.id, title: a.title, agencies: a.agencies, regions: [] };
        it.regions.push({ name: e.name, due: w.due });
        items.set(a.id, it);
      }
    }
    return { ...b, items: [...items.values()] };
  }).filter((b) => b.items.length);
  return (
    <section className="card plan-section" aria-labelledby="st-do">
      <div className="plan-section__head">
        <div>
          <h2 id="st-do">2. What to do, by when</h2>
          <p className="card__sub">{agency ? `${agency} tasks only. ` : ''}Each action is listed once, with the regions it applies to, in the order the storm reaches them. Times are from the advisory.</p>
        </div>
      </div>
      {groups.length === 0 && <p className="muted">No deadlines: the storm's centre does not come within 100 km of any region.</p>}
      <ol className="plan-time">
        {groups.map((b) => (
          <li key={b.id} className={`plan-time__group plan-time__group--${b.id}`}>
            <h3>{b.label}{b.sub && <small>{b.sub}</small>}</h3>
            <ul>
              {b.items.map((it) => (
                <li key={it.id}>
                  <span className="plan-time__what">{it.title}</span>
                  <AgencyTags ids={it.agencies} guide={g} active={agency} />
                  <span className="plan-time__where">
                    {it.regions.map((r) => <span key={r.name}>{r.name}{b.id !== 'now' && <small> by {fmtDue(r.due)}</small>}</span>)}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What each region at risk needs because of who lives there (its risk drivers, risk/decision.py): the specific preparation. */
function Prep({ entries, g, agency }: { entries: Entry[]; g: Guide; agency: string | null }) {
  const rows = entries.map((e) => ({ e, acts: (e.g?.actions ?? []).filter((a) => !agency || (a.agencies as string[]).includes(agency)).slice(0, 2) })).filter((x) => x.acts.length);
  if (!rows.length) return null;
  return (
    <section className="card plan-section" aria-labelledby="st-prep">
      <div className="plan-section__head">
        <div>
          <h2 id="st-prep">3. What each region at risk needs</h2>
          <p className="card__sub">Specific to the people and places there (poverty, weak housing, surge zones, past damage), for the regions this storm puts at moderate or higher risk.</p>
        </div>
      </div>
      <ul className="plan-prep">
        {rows.map(({ e, acts }) => (
          <li key={e.risk.psgc}>
            <a href={href({ page: 'area', id: e.risk.psgc })}><strong>{e.name}</strong></a>
            <ul>{acts.map((a) => <li key={a.id}><span>{a.title}</span><AgencyTags ids={a.agencies} guide={g} active={agency} /></li>)}</ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const joinWords = (w: string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`);
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'].at(n % 10) ?? 'th'}`;

function exportCsv(entries: Entry[], name: string, agency: string | null) {
  const head = ['storm', 'storm_rank', 'region', 'tier', 'risk_level', 'risk_score', 'reached_hours_after_t0', 'window', 'due_hours_after_t0', 'action', 'lead_agency', 'other_agencies', 'long_run_rank'];
  const rows = entries.flatMap((e) => (e.plan?.windows ?? []).flatMap((w) => w.actions.filter((a) => !agency || a.agencies.includes(agency)).map((a) => [
    name, e.risk.rank, e.g?.region_name ?? e.name, e.tier.label, e.risk.level, e.risk.score, e.row?.hours_after_t0,
    w.stage.label, Math.round(w.due), a.title, a.agencies[0], a.agencies.slice(1).join('; '), e.g?.priority_rank])));
  const csv = [head, ...rows].map((x) => x.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `taaap_storm_plan_${name.replace(/\W+/g, '_').toLowerCase()}${agency ? `_${agency}` : ''}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
