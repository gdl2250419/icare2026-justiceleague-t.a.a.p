/**
 * Decision-support pieces shared by the action plan, the region card and profile, the summary and the
 * storm panel. Everything shown comes from the backend's guidance file (risk/decision.py via
 * /api/decision): the actions, lead agencies, legal basis, planning figures and confidence. The only
 * thing worked out here is the storm action windows, by applying the backend's stages and
 * conditions to a storm's hours to impact (the same for Amihan, Bagwis and a custom storm).
 *
 * Design: recognition over recall. Every recommendation reads as "what · who · why · how sure":
 * a verb-first title, the lead agencies as tags, the driver behind it, and the confidence of the
 * region's place in the ranking.
 */
import type { DecisionAction, DecisionRegion } from '../api/contract.gen';
import { agencyName, type Guide } from '../api/decision';
import { href } from '../state/router';
import './decision.css';

const FACTOR_SHORT: Record<string, string> = { A: 'Hazard', B: 'Exposure', C: 'Vulnerability', D: 'Past damage' };

export function AgencyTags({ ids, guide, active }: { ids: string[]; guide?: Guide | null; active?: string | null }) {
  return (
    <span className="ds-agencies" aria-label={`Lead: ${ids.map((i) => agencyName(guide, i)).join(', ')}`}>
      {ids.map((id, k) => <span key={id} className={`ds-agency${active === id ? ' is-on' : ''}${k === 0 ? ' is-lead' : ''}`} title={`${agencyName(guide, id)}${k === 0 ? ' (lead)' : ''}`}>{id}</span>)}
    </span>
  );
}

export function ConfidenceTag({ c }: { c: DecisionRegion['confidence'] }) {
  return <span className={`ds-conf ds-conf--${c.level.toLowerCase().replace(' ', '-')}`} title={c.text}>{c.level === 'Not rated' ? 'Not rated' : `${c.level} confidence`}</span>;
}

export function TierTag({ r }: { r: DecisionRegion }) {
  return <span className={`ds-tier ds-tier--${r.tier.id}`}>{r.tier.label}</span>;
}

export function DriverChips({ r }: { r: DecisionRegion }) {
  if (!r.drivers.length) return <span className="ds-drivers muted small">No factor stands out</span>;
  return (
    <span className="ds-drivers" aria-label="What drives the risk">
      {r.drivers.map((d) => <span key={d.factor_id} className={`ds-driver${d.strong ? ' is-strong' : ''}`} title={`${d.name}: ${d.score.toFixed(0)} of 100`}>{FACTOR_SHORT[d.factor_id]} <b>{d.score.toFixed(0)}</b></span>)}
    </span>
  );
}

export function ActionItem({ a, guide, active, compact = false }: { a: DecisionAction; guide?: Guide | null; active?: string | null; compact?: boolean }) {
  return (
    <li className="ds-action">
      <div className="ds-action__head">
        <strong>{a.title}</strong>
        <AgencyTags ids={a.agencies} guide={guide} active={active} />
      </div>
      {!compact && <p className="ds-action__detail">{a.detail} <span className="ds-basis">{a.basis}</span></p>}
    </li>
  );
}

/**
 * "What this region needs": the tier, what drives its risk and the first actions, for the region card
 * on the map (compact) and the region profile.
 */
export function RegionNeeds({ r, guide, limit = 3, compact = false }: { r: DecisionRegion; guide: Guide; limit?: number; compact?: boolean }) {
  const shown = r.actions.slice(0, limit);
  return (
    <div className={`ds-needs${compact ? ' ds-needs--compact' : ''}`}>
      <div className="ds-needs__tags"><TierTag r={r} /><ConfidenceTag c={r.confidence} />{r.vulnerability_watch && <span className="ds-watch">Vulnerability watch</span>}</div>
      {!compact && <DriverChips r={r} />}
      <ol className="ds-actions">{shown.map((a) => <ActionItem key={a.id} a={a} guide={guide} compact={compact} />)}</ol>
      {r.watch_text && !compact && <p className="ds-watch-text">{r.watch_text}</p>}
      <a className="ds-more" href={href({ page: 'plan', focus: r.region_psgc })}>{r.actions.length > limit ? `All ${r.actions.length} actions in the action plan` : 'Open in the action plan'}</a>
    </div>
  );
}
