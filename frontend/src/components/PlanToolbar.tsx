/**
 * The action plan's controls in one place (Law of Proximity / Common Region): what to rank by, whose
 * tasks to show, and the hand-off (CSV, print). Both plan views use it, so the controls never move
 * when you switch between them (Jakob's Law: same place, same behaviour).
 */
import { useResource } from '../api/client';
import { agencyName, type Guide } from '../api/decision';
import { CUSTOM_ID, loadCustom } from '../sim/customStorm';
import { href, navigate } from '../state/router';

export function PlanToolbar({ g, storm, agency, agencies, onExport }: {
  g: Guide; storm: string | null; agency: string | null; agencies: string[]; onExport: () => void;
}) {
  const idx = useResource('/api/simulation');
  const hasCustom = storm === CUSTOM_ID || loadCustom() != null;
  const opts = [
    { value: '', label: 'Between storms' },
    ...(idx.data?.storms ?? []).map((s) => ({ value: s.id, label: `Typhoon ${s.name}` })),
    ...(hasCustom ? [{ value: CUSTOM_ID, label: 'My custom storm' }] : []),
  ];
  const go = (s: string | null, a: string | null) => navigate({ page: 'plan', storm: s || undefined, agency: a || undefined });
  return (
    <div className="plan-tools no-print">
      <div className="plan-tools__group" role="group" aria-labelledby="pt-rank">
        <span id="pt-rank" className="plan-tools__k">Rank regions for</span>
        <div className="plan-seg">
          {opts.map((o) => {
            const on = (storm ?? '') === o.value;
            return <a key={o.value} href={href({ page: 'plan', storm: o.value || undefined, agency: agency ?? undefined })} className={`plan-seg__opt${on ? ' is-on' : ''}`} aria-current={on ? 'page' : undefined}>{o.label}</a>;
          })}
          {!hasCustom && <a className="plan-seg__opt plan-seg__opt--add" href={href({ page: 'home', storm: CUSTOM_ID })}>+ Plot a storm</a>}
        </div>
      </div>
      <div className="plan-tools__row">
        <label className="plan-tools__group">
          <span className="plan-tools__k">Show tasks for</span>
          <select value={agency ?? ''} onChange={(e) => go(storm, e.target.value || null)}>
            <option value="">All agencies</option>
            {agencies.map((id) => <option key={id} value={id}>{id} · {agencyName(g, id)}</option>)}
          </select>
        </label>
        <div className="plan-tools__out">
          <button type="button" className="btn" onClick={onExport}>Download tasks (CSV)</button>
          <button type="button" className="btn" onClick={() => window.print()}>Print</button>
        </div>
      </div>
    </div>
  );
}
