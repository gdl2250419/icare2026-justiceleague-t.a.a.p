/**
 * Executive summary: one screen, and one landscape A4 page when printed.
 * "Export PDF" uses the browser's print-to-PDF, so it works offline and adds no dependency.
 */
import { useMemo } from 'react';
import { useData } from '../state/DataContext';
import { computeInsights } from '../data/insights';
import { MapView } from '../components/MapView';
import { ErrorState, IllustrativeBadge, Loading, RampLegend } from '../components/ui';
import { suggestedAction } from '../data/model';

export default function Summary() {
  const { status, error, retry, provinces, bench } = useData();
  const ins = useMemo(() => (provinces.length ? computeInsights(provinces) : null), [provinces]);
  if (status === 'error') return <ErrorState message={error} onRetry={retry} />;
  if (!ins) return <Loading height={600} />;

  const top = [...provinces].sort((a, b) => a.priorityRank - b.priorityRank).slice(0, 5);
  const lowUtil = provinces.filter((p) => (p.ldrrmfUtil2023 ?? 1) < 0.5).length;
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div className="summary-sheet" style={{ display: 'grid', gap: 'var(--s4)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <span className="eyebrow">Executive summary · {today}</span>
          <h1 style={{ marginTop: 6 }}>Disaster budgets, poverty and cyclone risk in 81 provinces</h1>
        </div>
        <button className="btn btn--primary no-print" onClick={() => window.print()}>Export as PDF</button>
      </div>

      <div className="takeaway" style={{ borderLeftColor: 'var(--risk-4)' }}>
        <span className="eyebrow">Bottom line</span>
        <p className="takeaway__text">{ins.headline} {ins.budgetPoverty.sentence}</p>
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.25fr) minmax(0,1fr) minmax(240px,0.8fr)', gap: 'var(--s4)' }}>
        {/* What we found */}
        <section className="card">
          <h2 style={{ marginBottom: 10 }}>What the data shows</h2>
          <table>
            <thead><tr><th>Link in the chain</th><th className="num">ρ</th><th>Reading</th></tr></thead>
            <tbody>
              <tr><td>Low budget ↔ high poverty</td><td className="num">{ins.budgetPoverty.rho.toFixed(2)}</td><td>{cap(ins.budgetPoverty.strength.word)}: funding does not follow poverty</td></tr>
              <tr><td>High poverty ↔ cyclone exposure*</td><td className="num">{ins.exposurePoverty.rho.toFixed(2)}</td><td>{cap(ins.exposurePoverty.strength.word)} (illustrative)</td></tr>
              <tr><td>Funding ↔ cyclone exposure*</td><td className="num">{ins.exposureBudget.rho.toFixed(2)}</td><td>{cap(ins.exposureBudget.strength.word)} (illustrative)</td></tr>
            </tbody>
          </table>
          <h2 style={{ margin: '16px 0 8px' }}>Priority areas (equal weights)</h2>
          <table>
            <thead><tr><th>#</th><th>Province</th><th className="num">Poverty</th><th className="num">₱/person</th><th>First step</th></tr></thead>
            <tbody>
              {top.map((p) => (
                <tr key={p.id}><td>{p.priorityRank}</td><td><strong>{p.name}</strong></td><td className="num">{p.poverty2023}%</td><td className="num">{p.ldrrmfPerCapita2023}</td><td style={{ fontSize: '0.78rem' }}>{suggestedAction(p)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Recommendations */}
        <section className="card">
          <h2 style={{ marginBottom: 10 }}>Recommendations</h2>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 10, fontSize: '0.92rem' }}>
            <li><strong>Add a needs-based top-up.</strong> LDRRMF is pegged to 5% of local income, so poorer LGUs get less per person. National or development-partner risk financing could be screened against the {ins.triple.length} triple-overlap provinces.</li>
            <li><strong>Strengthen absorption alongside funding.</strong> {lowUtil} of {provinces.length} provinces spent less than half of their 2023 disaster fund (median {Math.round(bench.utilMedian * 100)}%). Planning and procurement support may unlock more than new money would.</li>
            <li><strong>Connect authoritative hazard data.</strong> Replace the illustrative exposure proxy with PAGASA or IBTrACS tracks and storm-surge maps before using the ranking for allocation.</li>
            <li><strong>Publish the decision rules.</strong> Keep weights and thresholds open, so LGUs can contest and improve the ranking.</li>
          </ol>
        </section>

        {/* Map + limits */}
        <section className="card" style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
          <MapView provinces={provinces} metric="priority" height={300} interactive={false} />
          <RampLegend kind="risk" title="Overlap" low="Low" high="High" />
          <div className="note note--warn" style={{ fontSize: '0.78rem' }}>
            <strong>Limits.</strong> Correlation is not causation. *Exposure uses 9 approximate analog tracks. Population is derived from PSA poverty counts. Some poverty estimates have CV &gt; 20%. NCR is not covered.
          </div>
          <IllustrativeBadge label="Exposure figures are illustrative" />
        </section>
      </div>
      <p className="card__sub">Sources: PSA Official Poverty Statistics (2023); BLGF LDRRMF by LGU (FY2023); BetterGov.PH DPWH contracts (locations). Generated by the Risk Overlap Explorer, an exploratory decision-support tool.</p>
    </div>
  );
}
const cap = (s: string) => s.replace(/^a /, '').replace(/^./, (c) => c.toUpperCase());
