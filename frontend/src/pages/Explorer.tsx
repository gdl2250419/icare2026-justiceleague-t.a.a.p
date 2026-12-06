import { useMemo, useState } from 'react';
import { useData } from '../state/DataContext';
import { computeInsights, fmtRho, type Relationship } from '../data/insights';
import { Scatter, type ScatterPoint } from '../components/Scatter';
import { ErrorState, IllustrativeBadge, Loading, PageHead, RampLegend, Segmented, SourceBadge, Takeaway } from '../components/ui';
import { riskColor } from '../lib/scales';
import { navigate } from '../state/router';
import type { Province } from '../data/model';

type Lens = 'budget-poverty' | 'exposure-poverty' | 'exposure-budget';

const LENSES: Record<Lens, {
  title: string; x: (p: Province) => number; y: (p: Province) => number; xLabel: string; yLabel: string;
  xFmt: (v: number) => string; yFmt: (v: number) => string; logX?: boolean; illustrative: boolean;
  concern: { x: 'low' | 'high'; y: 'low' | 'high'; label: string }; link: string;
}> = {
  'budget-poverty': {
    title: 'Link 1: Low budget → high poverty?', link: 'Budget ↔ Poverty',
    x: (p) => p.ldrrmfPerCapita2023!, y: (p) => p.poverty2023!,
    xLabel: 'Disaster fund per person, 2023 (₱)', yLabel: 'Poverty incidence, 2023 (%)',
    xFmt: (v) => `₱${Math.round(v).toLocaleString()}`, yFmt: (v) => `${v.toFixed(0)}%`, logX: true, illustrative: false,
    concern: { x: 'low', y: 'high', label: 'Poorer and under-funded' },
  },
  'exposure-poverty': {
    title: 'Link 2: High poverty ↔ high cyclone risk?', link: 'Exposure ↔ Poverty',
    x: (p) => p.exposure * 100, y: (p) => p.poverty2023!,
    xLabel: 'Cyclone exposure index (illustrative, 0–100)', yLabel: 'Poverty incidence, 2023 (%)',
    xFmt: (v) => v.toFixed(0), yFmt: (v) => `${v.toFixed(0)}%`, illustrative: true,
    concern: { x: 'high', y: 'high', label: 'Poorer and more exposed' },
  },
  'exposure-budget': {
    title: 'Does funding follow exposure?', link: 'Exposure ↔ Budget',
    x: (p) => p.exposure * 100, y: (p) => p.ldrrmfPerCapita2023!,
    xLabel: 'Cyclone exposure index (illustrative, 0–100)', yLabel: 'Disaster fund per person (₱)',
    xFmt: (v) => v.toFixed(0), yFmt: (v) => `₱${Math.round(v)}`, illustrative: true,
    concern: { x: 'high', y: 'low', label: 'Exposed but under-funded' },
  },
};

export default function Explorer() {
  const { status, error, retry, provinces } = useData();
  const [lens, setLens] = useState<Lens>('budget-poverty');
  const [selected, setSelected] = useState<string>();
  const ins = useMemo(() => (provinces.length ? computeInsights(provinces) : null), [provinces]);
  const L = LENSES[lens];
  const valid = provinces.filter((p) => p.poverty2023 != null && p.ldrrmfPerCapita2023 != null);
  const points: ScatterPoint[] = valid.map((p) => ({
    id: p.id, x: L.x(p), y: L.y(p), label: p.name, color: riskColor(p.priorityScore),
    r: 4 + 9 * Math.sqrt((p.popEstK ?? 0) / 4300), detail: `Priority #${p.priorityRank}${p.lowPrecision ? ' · low-precision poverty estimate' : ''}`,
  }));
  const labelIds = new Set([...valid].sort((a, b) => a.priorityRank - b.priorityRank).slice(0, 3).map((p) => p.id));
  const relMap: Record<Lens, Relationship | undefined> = { 'budget-poverty': ins?.budgetPoverty, 'exposure-poverty': ins?.exposurePoverty, 'exposure-budget': ins?.exposureBudget };
  const rel = relMap[lens];

  if (status === 'error') return <ErrorState message={error} onRetry={retry} />;

  return (
    <>
      <PageHead eyebrow="Correlation explorer" title="Testing the chain: low budget → high poverty → high risk"
        intro="Each link is tested separately, using rank correlation (Spearman), which is robust to outliers such as small, well-funded Batanes. Where a link is weak, we say so." />

      {!rel ? <Loading height={110} /> : (
        <Takeaway meta={<><span>{fmtRho(rel)}</span>{L.illustrative ? <IllustrativeBadge /> : <SourceBadge>Official data only</SourceBadge>}</>}>
          {rel.sentence}
        </Takeaway>
      )}

      <div className="grid grid-main" style={{ marginTop: 'var(--s5)' }}>
        <section className="card" aria-labelledby="ex-h" data-demo="scatter">
          <div className="card__head">
            <h2 id="ex-h">{L.title}</h2>
            <Segmented label="Relationship" value={lens} onChange={(v) => { setLens(v); setSelected(undefined); }}
              options={(Object.keys(LENSES) as Lens[]).map((k) => ({ value: k, label: LENSES[k].link }))} />
          </div>
          {status === 'loading' ? <Loading height={460} /> : (
            <Scatter points={points} xLabel={L.xLabel} yLabel={L.yLabel} xFormat={L.xFmt} yFormat={L.yFmt} logX={L.logX}
              concern={L.concern} labelIds={labelIds} selectedId={selected} trend={false}
              onSelect={(id) => (selected === id ? navigate({ page: 'area', id }) : setSelected(id))} />
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
            <RampLegend kind="risk" title="Dot colour: overlap score" low="Low" high="High" />
            <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>Dot size = population. Click once to label, twice to open the province.</span>
          </div>
        </section>

        <aside className="grid" style={{ alignContent: 'start' }}>
          <section className="card" aria-labelledby="chain-h">
            <h2 id="chain-h" style={{ marginBottom: 12 }}>How strong is each link?</h2>
            {!ins ? <Loading height={160} /> : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>
                {[ins.budgetPoverty, ins.exposurePoverty, ins.exposureBudget].map((r, i) => (
                  <li key={r.key} style={{ display: 'grid', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>{['Budget ↔ Poverty', 'Exposure ↔ Poverty', 'Exposure ↔ Budget'][i]}</strong>
                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>ρ = {r.rho.toFixed(2)}</span>
                    </div>
                    <StrengthBar rho={r.rho} />
                    <span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{r.strength.word.replace(/^a /, '').replace(/^./, (c) => c.toUpperCase())} relationship{i > 0 ? ' · uses illustrative exposure' : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card" aria-labelledby="read-h">
            <h2 id="read-h" style={{ marginBottom: 8 }}>Reading this honestly</h2>
            <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 8, fontSize: '0.88rem', color: 'var(--ink-2)' }}>
              <li><strong>Correlation is not causation.</strong> Even a strong pattern would not show that low budgets <em>cause</em> poverty.</li>
              <li>The LDRRMF is set by law at no less than <strong>5% of an LGU's regular income</strong>, so funding per person largely mirrors local revenue capacity rather than need.</li>
              <li>Cyclone exposure here comes from <strong>9 approximate analog tracks</strong>, not a hazard model. Treat Links 2 and 3 as illustrative until PAGASA/IBTrACS data is connected.</li>
              <li>Some provincial poverty estimates have CVs above 20% (low precision). They are flagged on each province page.</li>
            </ul>
          </section>
        </aside>
      </div>
    </>
  );
}

/** Diverging bar from −1 to +1 so the sign of the relationship is visible at a glance. */
function StrengthBar({ rho }: { rho: number }) {
  const w = Math.abs(rho) * 50;
  return (
    <div aria-hidden="true" style={{ position: 'relative', height: 10, background: 'var(--surface-2)', borderRadius: 5 }}>
      <div style={{ position: 'absolute', left: '50%', top: -3, bottom: -3, width: 2, background: 'var(--muted)' }} />
      <div style={{ position: 'absolute', top: 0, bottom: 0, borderRadius: 5, background: 'var(--brand-2)', left: rho < 0 ? `${50 - w}%` : '50%', width: `${w}%` }} />
    </div>
  );
}
