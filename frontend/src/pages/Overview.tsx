import { useMemo, useState } from 'react';
import { useData } from '../state/DataContext';
import { computeInsights, fmtRho } from '../data/insights';
import { MapView, METRIC_LABEL, type MapMetric } from '../components/MapView';
import { ErrorState, IllustrativeBadge, Kpi, Loading, PageHead, RampLegend, Segmented, SourceBadge, Takeaway, Empty } from '../components/ui';
import { href, navigate } from '../state/router';

export default function Overview() {
  const { status, error, retry, provinces, analogs } = useData();
  // Hick's Law: four map lenses only, defaulting to the one that answers "where first?"
  const [metric, setMetric] = useState<MapMetric>('priority');
  const [region, setRegion] = useState('all');
  const ins = useMemo(() => (provinces.length ? computeInsights(provinces) : null), [provinces]);
  const regions = useMemo(() => [...new Set(provinces.map((p) => p.region))].sort(regionSort), [provinces]);
  const shown = region === 'all' ? provinces : provinces.filter((p) => p.region === region);
  const dim = useMemo(() => new Set(provinces.filter((p) => region !== 'all' && p.region !== region).map((p) => p.id)), [provinces, region]);
  const top = [...shown].sort((a, b) => a.priorityRank - b.priorityRank).slice(0, 7); // Miller's Law: 7 items

  if (status === 'error') return <ErrorState message={error} onRetry={retry} />;

  return (
    <>
      <PageHead eyebrow="Overview" title="Where budget gaps, poverty and cyclone risk overlap"
        intro="A decision-support view of 81 Philippine provinces. It brings together local disaster-fund budgets (BLGF), official poverty statistics (PSA), and an illustrative cyclone-exposure proxy." />

      {!ins ? <Loading height={110} /> : (
        <Takeaway meta={<><SourceBadge>PSA 2023 · BLGF LDRRMF 2023</SourceBadge><IllustrativeBadge label="Exposure: illustrative" /><span>{ins.budgetPoverty.sentence} {fmtRho(ins.budgetPoverty)}.</span></>}>
          {ins.headline}
        </Takeaway>
      )}

      <div className="grid grid-4" style={{ marginTop: 'var(--s5)' }} data-demo="kpis">
        {!ins ? [0, 1, 2, 3].map((i) => <Loading key={i} height={120} />) : <>
          <Kpi label="Provinces analysed" value={ins.n} note="NCR excluded: no province-level poverty figure" />
          <Kpi label="Median poverty, 2023" value={`${ins.mPov.toFixed(1)}%`} note="Share of population below poverty line (PSA)" />
          <Kpi label="Median disaster fund / person" value={`₱${Math.round(ins.mBud).toLocaleString()}`} note="2023 LDRRMF appropriation, all LGUs in province" />
          <Kpi label="Triple-overlap provinces" value={ins.triple.length} note="Poor + under-funded + exposed (above/below median)" badge={<IllustrativeBadge label="Uses illustrative exposure" />} />
        </>}
      </div>

      <div className="grid grid-main" style={{ marginTop: 'var(--s5)' }}>
        <section className="card" aria-labelledby="map-h" data-demo="map">
          <div className="card__head">
            <div>
              <h2 id="map-h">{METRIC_LABEL[metric]}</h2>
              <p className="card__sub">Circle size = estimated population. Colour = quintile (darker = worse). Dashed lines = analog cyclone tracks.</p>
            </div>
            {metric === 'exposure' || metric === 'priority' ? <IllustrativeBadge label="Includes illustrative exposure" /> : null}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s3)', marginBottom: 'var(--s3)', alignItems: 'end' }}>
            <Segmented label="Map indicator" value={metric} onChange={setMetric} options={[
              { value: 'priority', label: 'Priority' }, { value: 'poverty', label: 'Poverty' }, { value: 'budget', label: 'Budget' }, { value: 'exposure', label: 'Exposure' },
            ]} />
            <label className="field">Region
              <select value={region} onChange={(e) => setRegion(e.target.value)}>
                <option value="all">All regions</option>
                {regions.map((r) => <option key={r}>{r}</option>)}
              </select>
            </label>
          </div>
          {status === 'loading' ? <Loading height={560} /> : (
            <MapView provinces={provinces} metric={metric} dimIds={dim} tracks={metric === 'exposure' || metric === 'priority' ? analogs : []}
              onSelect={(p) => navigate({ page: 'area', id: p.id })} height={600} />
          )}
          <div style={{ marginTop: 'var(--s3)' }}>
            {metric === 'budget'
              ? <RampLegend kind="budget" title="Disaster fund / person" low="Lowest 20%" high="Highest 20%" />
              : <RampLegend kind="risk" title={METRIC_LABEL[metric]} low="Lowest 20%" high="Highest 20%" />}
          </div>
        </section>

        <aside className="card" aria-labelledby="top-h" data-demo="toplist">
          <div className="card__head">
            <div><h2 id="top-h">Where to look first</h2><p className="card__sub">{region === 'all' ? 'Top 7 nationally' : `Top in ${region}`} by overlap score</p></div>
          </div>
          {status === 'loading' ? <Loading /> : top.length === 0 ? <Empty /> : (
            <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 'var(--s2)' }}>
              {top.map((p) => (
                <li key={p.id}>
                  <a href={href({ page: 'area', id: p.id })} style={{ display: 'grid', gridTemplateColumns: '36px 1fr auto', gap: 12, alignItems: 'center', padding: '10px 12px', borderRadius: 10, textDecoration: 'none', color: 'inherit', background: 'var(--surface-2)', minHeight: 56 }}>
                    <span style={{ fontWeight: 800, fontSize: '1.1rem', color: 'var(--brand)' }}>#{p.priorityRank}</span>
                    <span><strong>{p.name}</strong><br /><span style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{p.region} · poverty {p.poverty2023}% · ₱{p.ldrrmfPerCapita2023}/person</span></span>
                    <span aria-hidden="true">→</span>
                  </a>
                </li>
              ))}
            </ol>
          )}
          <a className="btn btn--primary" style={{ marginTop: 'var(--s4)', width: '100%' }} href={href({ page: 'priorities' })}>See all priorities and rationale</a>
          <p className="note" style={{ marginTop: 'var(--s4)' }}>
            Rankings are <strong>exploratory indicators</strong>, not findings of wrongdoing or proof of need. Correlation is not causation.
          </p>
        </aside>
      </div>
    </>
  );
}

/** Sort regions in the official order (CAR, I…XIII, MIMAROPA, NIR, BARMM). */
const ORDER = ['CAR', 'Region I', 'Region II', 'Region III', 'Region IV-A', 'MIMAROPA', 'Region V', 'Region VI', 'NIR', 'Region VII', 'Region VIII', 'Region IX', 'Region X', 'Region XI', 'Region XII', 'Region XIII', 'BARMM'];
export const regionSort = (a: string, b: string) => (ORDER.indexOf(a) + 99 * +(ORDER.indexOf(a) < 0)) - (ORDER.indexOf(b) + 99 * +(ORDER.indexOf(b) < 0));
