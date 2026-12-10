/**
 * The storm bar under the header: which simulated storm every number on the page follows, and the
 * one place to change it (Jakob's Law: a scenario switch in the same spot on every page). Shown on
 * every page except Disaster funds, which compares budgets and does not depend on a storm.
 */
import { useResource } from '../api/client';
import { setActiveStorm, useActiveStorm } from '../sim/activeStorm';
import { CUSTOM_ID, loadCustom } from '../sim/customStorm';
import { href } from '../state/router';

export function StormContext() {
  const sid = useActiveStorm();
  const idx = useResource('/api/simulation');
  const hasCustom = sid === CUSTOM_ID || loadCustom() != null;
  const opts = [
    ...(idx.data?.storms ?? []).map((s) => ({ id: s.id, label: `Typhoon ${s.name}`, sub: `towards ${s.focus}` })),
    ...(hasCustom ? [{ id: CUSTOM_ID, label: 'My custom storm', sub: 'your plotted track' }] : []),
  ];
  return (
    <div className="storm-ctx no-print" role="region" aria-label="Simulated storm">
      <div className="storm-ctx__inner">
        <span className="storm-ctx__k">Planning for</span>
        <div className="storm-ctx__opts" role="radiogroup" aria-label="Simulated storm">
          {opts.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={sid === o.id} className={`storm-ctx__opt${sid === o.id ? ' is-on' : ''}`} onClick={() => setActiveStorm(o.id)}>{o.label}<span className="sr-only"> ({o.sub})</span></button>
          ))}
          <a className="storm-ctx__opt storm-ctx__opt--add" href={href({ page: 'home', storm: CUSTOM_ID })}>{hasCustom ? 'Edit my storm' : '+ Plot a storm'}</a>
        </div>
        <span className="storm-ctx__tag">Simulated · not a PAGASA forecast</span>
        <a className="storm-ctx__map" href={href({ page: 'home', storm: sid })}>See it on the map →</a>
      </div>
    </div>
  );
}
