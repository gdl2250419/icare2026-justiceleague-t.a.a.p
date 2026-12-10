/**
 * Action plan for one storm: "this storm is coming, which regions need us first?"
 *
 * The between-storm plan ranks regions by long-run priority. Once a storm is chosen, the order follows
 * what THIS storm does: each region's storm impact (risk/simulation.py storm_impact: the storm's wind
 * and rain at the region, weighted by how close the centre passes, combined with the people at risk
 * there), triaged by the backend's storm tiers (risk/decision.py STORM_TIERS). A region the storm
 * crosses moves up even if it ranks low between storms. For Amihan and Bagwis the numbers come from
 * the backend files; a custom storm is built in the browser with the same stated rule.
 *
 * Each card says why (wind, rain, people at risk), what to do by when (the storm action windows,
 * counted back from when the centre first comes within 100 km), who leads, and how the region ranks
 * between storms, so the change in order is visible and explained.
 */
import { useMemo } from 'react';
import { useResource, useScenario } from '../api/client';
import type { DecisionRegion, RegionsResponse } from '../api/contract.gen';
import { IMPACT_STYLE, fmtDue, fmtLead, stormPlan, type Guide, type RegionPlan } from '../api/decision';
import { useModel, type SimView } from '../api/model';
import { AgencyTags } from '../components/decision';
import { PlanToolbar } from '../components/PlanToolbar';
import { BackendState, Takeaway } from '../components/ui';
import { CUSTOM_ID, buildCustomStorm, loadCustom } from '../sim/customStorm';
import { href } from '../state/router';

type Row = SimView['regions'][number];
interface Entry { row: Row; g: DecisionRegion | undefined; plan: RegionPlan | undefined }

/** Loads the storm (a backend scenario, or the custom storm kept in this tab) and hands it on. */
export function StormPlan({ g, sid, agency }: { g: Guide; sid: string; agency: string | null }) {
  const idx = useResource('/api/simulation');
  const meta = idx.data?.storms.find((s) => s.id === sid) ?? null;
  const scen = useScenario(meta ? meta.default : null);
  const isCustom = sid === CUSTOM_ID;
  const m = useModel();
  const geo = useResource<RegionsResponse>(isCustom ? '/api/regions' : null);
  const custom = useMemo(() => (isCustom ? loadCustom() : null), [isCustom]);
  const customView = useMemo(() => (custom && geo.data && m.regions.length ? buildCustomStorm(custom, geo.data, m.regions, 0, null) : null), [custom, geo.data, m.regions]);

  if (isCustom) {
    if (!custom) return <p className="card">No custom storm has been plotted in this tab yet. <a href={href({ page: 'home', storm: CUSTOM_ID })}>Plot one on the map</a>, then come back.</p>;
    return (
      <BackendState status={customView ? 'ready' : geo.status === 'error' ? 'error' : 'loading'} error={geo.error} onRetry={geo.retry} height={420}>
        {() => <Body g={g} view={customView!} name="the custom storm" sid={sid} agency={agency} />}
      </BackendState>
    );
  }
  if (idx.status === 'ready' && !meta) return <p className="card">There is no simulated storm called {sid}.</p>;
  return (
    <BackendState status={scen.data ? 'ready' : scen.status === 'error' || idx.status === 'error' ? 'error' : 'loading'} error={scen.error ?? idx.error} onRetry={() => { idx.retry(); scen.retry(); }} height={420}>
      {() => <Body g={g} view={{ ...scen.data!, custom: false }} name={`Typhoon ${meta!.name}`} sid={sid} agency={agency} />}
    </BackendState>
  );
}

function Body({ g, view, name, sid, agency }: { g: Guide; view: SimView; name: string; sid: string; agency: string | null }) {
  const byCode = useMemo(() => new Map(g.regions.map((r) => [r.region_psgc, r])), [g]);
  // windows as they stand at the advisory (T0): what is due, and when, counted from now
  const plans = useMemo(() => new Map(stormPlan(g, view.regions, 0).map((p) => [p.region.region_psgc, p])), [g, view.regions]);
  const entries: Entry[] = [...view.regions].sort((a, b) => a.storm_impact.rank - b.storm_impact.rank)
    .map((row) => ({ row, g: byCode.get(row.region_psgc), plan: plans.get(row.region_psgc) }));
  const reached = new Set(view.regions.map((r) => r.region_psgc));
  const outside = g.regions.filter((r) => !reached.has(r.region_psgc));
  const tierOf = (e: Entry) => g.storm_tiers.find((t) => (t.levels as string[]).includes(e.row.storm_impact.level))!;
  const now = entries.filter((e) => tierOf(e).id === 'act-now');
  const prepare = entries.filter((e) => tierOf(e).id === 'prepare');
  const firstHit = entries.filter((e) => e.row.hours_after_t0 != null).sort((a, b) => a.row.hours_after_t0! - b.row.hours_after_t0!)[0];
  const lead = now.length ? now : prepare;
  // agencies with at least one storm task here, most involved first
  const agencies = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of plans.values()) for (const w of p.windows) for (const a of w.actions) for (const id of a.agencies) n.set(id, (n.get(id) ?? 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  }, [plans]);

  return (
    <>
      <Takeaway meta={<>
        <span className="plan-simtag">Simulated · not a PAGASA forecast</span>
        <a href={href({ page: 'home', storm: sid })}>See {name} on the map</a>
      </>}>
        {lead.length
          ? <>{now.length ? 'Act now in' : 'Prepare'} <strong>{joinWords(lead.map((e) => e.row.region_short))}</strong>.</>
          : <>{name} reaches no region hard. Monitor the regions near its track.</>}
        {firstHit && <> First impact: {firstHit.row.region_short} in {fmtLead(firstHit.row.hours_after_t0!)}.</>}
      </Takeaway>

      <PlanToolbar g={g} storm={sid} agency={agency} agencies={agencies} onExport={() => exportCsv(entries, name, agency, tierOf)} />

      <section className="card plan-section" aria-labelledby="st-rank">
        <div className="plan-section__head">
          <div>
            <h2 id="st-rank">1. Who is hit hardest</h2>
            <p className="card__sub">Ranked by storm impact: how hard {name} hits each region, and how many vulnerable people live there.</p>
          </div>
          <Legend />
        </div>
        <div className="table-wrap">
          <table className="plan-rank">
            <thead><tr><th className="num">#</th><th>Region</th><th>Storm impact</th><th>Reached</th><th>Between storms</th><th>What drives it</th></tr></thead>
            <tbody>
              {entries.map((e) => <RankRow key={e.row.region_psgc} e={e} tier={tierOf(e).label} />)}
            </tbody>
          </table>
        </div>
        <p className="small muted plan-section__foot">
          {outside.length} other region{outside.length === 1 ? ' is' : 's are'} outside this storm's reach and keep{outside.length === 1 ? 's' : ''} the <a href={href({ page: 'plan' })}>between-storm plan</a>.
        </p>
      </section>

      <Timeline entries={entries} g={g} agency={agency} />

      <details className="card plan-rules">
        <summary><strong>How the storm ranking is made</strong></summary>
        <ul>
          <li>Storm impact (0–100) combines how hard the storm hits (60% wind, 40% rain) with the people at risk (population exposure and vulnerability). A region ranks high only if both are high.</li>
          <li>Wind counts fully for a direct hit and fades to nothing 100 km from the centre. 62 km/h scores 0 and 280 km/h scores 100; 50 mm of rain scores 0 and 400 mm scores 100.</li>
          <li>Severe or High impact: act now. Moderate: prepare. Low: monitor.</li>
          <li>Deadlines count back 72, 48, 24 and 12 h from when the centre first comes within 100 km of the region, from the advisory (T0).</li>
        </ul>
        <p className="small muted">{view.disclaimer} {g.disclaimer}</p>
      </details>
    </>
  );
}

function Legend() {
  return (
    <ul className="plan-legend" aria-label="Impact levels">
      {(['Severe', 'High', 'Moderate', 'Low'] as const).map((l) => <li key={l}><i style={{ background: IMPACT_STYLE[l].color }} />{l}</li>)}
    </ul>
  );
}

function RankRow({ e, tier }: { e: Entry; tier: string }) {
  const { row } = e, s = row.storm_impact, st = IMPACT_STYLE[s.level];
  const base = e.g?.priority_rank ?? null;
  const moved = base != null ? base - s.rank : 0;
  // the strongest of the three parts, in words
  const parts = [['wind', s.wind], ['rain', s.rain], ['people at risk', s.people]] as const;
  const why = [...parts].sort((a, b) => b[1] - a[1]).filter(([, v]) => v >= 25).map(([k]) => k);
  return (
    <tr>
      <td className="num"><span className="plan-rank__n" style={{ background: st.color, color: st.ink }}>{s.rank}</span></td>
      <td>
        <a href={href({ page: 'area', id: row.region_psgc })}><strong>{row.region_short}</strong></a>
        <small className="plan-rank__sub">{row.exposure_level} · {tier}</small>
      </td>
      <td>
        <span className="plan-rank__bar" aria-hidden="true"><b style={{ width: `${s.score}%`, background: st.color }} /></span>
        <span className="plan-rank__score"><strong>{s.score.toFixed(0)}</strong> {s.level}</span>
      </td>
      <td>{row.hours_after_t0 != null ? `in ${fmtLead(row.hours_after_t0)}` : <span className="muted">not within 100 km</span>}</td>
      <td>
        {base != null ? <>{ordinal(base)}{moved >= 3 && <span className="plan-rank__up" title={`Up ${moved} places for this storm`}>▲ {moved}</span>}</> : <span className="muted">–</span>}
      </td>
      <td className="small">{why.length ? cap(why.join(', ')) : <span className="muted">low on all three</span>}</td>
    </tr>
  );
}

/**
 * One timeline for every region: actions grouped by deadline, each listing the regions it applies to.
 * Most actions are the same across regions; listing them once (with the regions) instead of once per
 * region keeps the page short and makes the order of work plain.
 */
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
        it.regions.push({ name: e.row.region_short, due: w.due });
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
          <p className="card__sub">{agency ? `${agency} tasks only. ` : ''}Each action is listed once, with the regions it applies to. Times are from the advisory.</p>
        </div>
      </div>
      {groups.length === 0 && <p className="muted">No action windows open: no region is within 100 km of the track.</p>}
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

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const joinWords = (w: string[]) => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`);
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'].at(n % 10) ?? 'th'}`;

function exportCsv(entries: Entry[], name: string, agency: string | null, tierOf: (e: Entry) => { label: string }) {
  const head = ['storm', 'storm_rank', 'region', 'storm_tier', 'impact_level', 'impact_score', 'reached_hours_after_t0', 'window', 'due_hours_after_t0', 'action', 'lead_agency', 'other_agencies', 'between_storm_rank'];
  const rows = entries.flatMap((e) => (e.plan?.windows ?? []).flatMap((w) => w.actions.filter((a) => !agency || a.agencies.includes(agency)).map((a) => [
    name, e.row.storm_impact.rank, e.row.region_name, tierOf(e).label, e.row.storm_impact.level, e.row.storm_impact.score, e.row.hours_after_t0,
    w.stage.label, Math.round(w.due), a.title, a.agencies[0], a.agencies.slice(1).join('; '), e.g?.priority_rank])));
  const csv = [head, ...rows].map((x) => x.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `taaap_storm_plan_${name.replace(/\W+/g, '_').toLowerCase()}${agency ? `_${agency}` : ''}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
