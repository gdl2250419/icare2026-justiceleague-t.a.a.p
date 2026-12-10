/**
 * The action plan's controls in one place (Law of Proximity / Common Region): whose tasks to show and
 * the hand-off (CSV, print). The storm itself is chosen in the storm bar above every page.
 */
import { agencyName, type Guide } from '../api/decision';
import { navigate } from '../state/router';

export function PlanToolbar({ g, agency, agencies, onExport }: {
  g: Guide; agency: string | null; agencies: string[]; onExport: () => void;
}) {
  return (
    <div className="plan-tools no-print">
      <div className="plan-tools__row">
        <label className="plan-tools__group">
          <span className="plan-tools__k">Show tasks for</span>
          <select value={agency ?? ''} onChange={(e) => navigate({ page: 'plan', agency: e.target.value || undefined })}>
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
