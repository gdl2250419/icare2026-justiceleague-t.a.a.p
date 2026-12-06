import { useMemo, useState } from 'react';
import { useData } from '../state/DataContext';
import { DEFAULT_WEIGHTS, rationale, suggestedAction, type Weights } from '../data/model';
import { Empty, ErrorState, IllustrativeBadge, Loading, PageHead, Segmented, Takeaway } from '../components/ui';
import { href } from '../state/router';
import { riskColor, classOf, inkOn } from '../lib/scales';
import { regionSort } from './Overview';

export default function Priorities() {
  const { status, error, retry, provinces, bench, weights, setWeights } = useData();
  const [region, setRegion] = useState('all');
  const [showN, setShowN] = useState<'10' | '20' | 'all'>('10');
  const [hideLowPrecision, setHideLowPrecision] = useState(false);
  const regions = useMemo(() => [...new Set(provinces.map((p) => p.region))].sort(regionSort), [provinces]);

  const list = useMemo(() => provinces
    .filter((p) => region === 'all' || p.region === region)
    .filter((p) => !hideLowPrecision || !p.lowPrecision)
    .sort((a, b) => a.priorityRank - b.priorityRank), [provinces, region, hideLowPrecision]);
  const shown = showN === 'all' ? list : list.slice(0, +showN);

  if (status === 'error') return <ErrorState message={error} onRetry={retry} />;

  const top3 = list.slice(0, 3).map((p) => p.name).join(', ');
  const isDefault = weights.poverty === 1 && weights.budget === 1 && weights.exposure === 1;

  return (
    <>
      <PageHead eyebrow="Policy priorities" title="Where to fund or act first"
        intro="Provinces ranked by an overlap score: the weighted average of three percentile ranks (higher poverty, lower disaster fund per person, higher cyclone exposure). The weights are adjustable and published, so anyone can test whether the ranking holds up under different value judgements." />

      {status === 'loading' ? <Loading height={110} /> : (
        <Takeaway meta={<><IllustrativeBadge label="Exposure component is illustrative" /><span>{isDefault ? 'Equal weights' : `Custom weights ${weights.poverty}:${weights.budget}:${weights.exposure}`}</span></>}>
          {list.length ? <>With {isDefault ? 'equal' : 'the chosen'} weights, the strongest overlaps are in {top3}. Use this ranking to screen for further review, not to allocate funds by formula.</> : 'No provinces match these filters.'}
        </Takeaway>
      )}

      <div className="grid grid-main" style={{ marginTop: 'var(--s5)', gridTemplateColumns: 'minmax(0, 2.2fr) minmax(300px, 1fr)' }}>
        <section className="card" aria-labelledby="rank-h" data-demo="ranking">
          <div className="card__head">
            <h2 id="rank-h">Ranked overlap areas</h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <Segmented label="How many" value={showN} onChange={setShowN} options={[{ value: '10', label: 'Top 10' }, { value: '20', label: 'Top 20' }, { value: 'all', label: 'All' }]} />
              <button className="btn" onClick={() => exportCsv(list, bench)}>Export CSV</button>
            </div>
          </div>
          {status === 'loading' ? <Loading height={480} /> : shown.length === 0 ? <Empty /> : (
            <div className="table-wrap">
              <table>
                <caption className="sr-only">Provinces ranked by overlap priority score with rationale</caption>
                <thead><tr><th>#</th><th>Province</th><th className="num">Poverty</th><th className="num">₱ / person</th><th className="num">Exposure*</th><th>Rationale and suggested first step</th></tr></thead>
                <tbody>
                  {shown.map((p) => {
                    const c = classOf(p.priorityScore);
                    return (
                      <tr key={p.id}>
                        <td><span style={{ display: 'inline-grid', placeItems: 'center', minWidth: 36, height: 30, borderRadius: 8, fontWeight: 800, background: riskColor(p.priorityScore), color: inkOn(c) }}>{p.priorityRank}</span></td>
                        <td><a href={href({ page: 'area', id: p.id })}><strong>{p.name}</strong></a><br /><span style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>{p.region}</span>
                          {p.lowPrecision && <><br /><span className="badge badge--caution" style={{ marginTop: 4 }}>Low-precision poverty</span></>}</td>
                        <td className="num">{p.poverty2023}%</td>
                        <td className="num">₱{p.ldrrmfPerCapita2023?.toLocaleString()}</td>
                        <td className="num">{Math.round(p.exposure * 100)}</td>
                        <td style={{ fontSize: '0.84rem', color: 'var(--ink-2)', minWidth: 300 }}>
                          {rationale(p, bench).slice(0, 3).join(' ')}
                          <div style={{ marginTop: 6, color: 'var(--brand)', fontWeight: 600 }}>→ {suggestedAction(p)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="card__sub" style={{ marginTop: 8 }}>*Exposure index 0–100 is derived from approximate analog cyclone tracks (illustrative).</p>
        </section>

        <aside className="grid" style={{ alignContent: 'start' }}>
          <section className="card" aria-labelledby="w-h" data-demo="weights">
            <h2 id="w-h" style={{ marginBottom: 4 }}>Decision rules</h2>
            <p className="card__sub" style={{ marginBottom: 12 }}>Adjust the weights to see how robust the ranking is.</p>
            <WeightSlider label="Poverty (PSA 2023)" k="poverty" w={weights} set={setWeights} />
            <WeightSlider label="Low disaster fund / person (BLGF 2023)" k="budget" w={weights} set={setWeights} />
            <WeightSlider label="Cyclone exposure (illustrative)" k="exposure" w={weights} set={setWeights} />
            <button className="btn" style={{ marginTop: 8, width: '100%' }} onClick={() => setWeights(DEFAULT_WEIGHTS)} disabled={isDefault}>Reset to equal weights</button>
          </section>
          <section className="card" aria-labelledby="f-h">
            <h2 id="f-h" style={{ marginBottom: 12 }}>Filters</h2>
            <div style={{ display: 'grid', gap: 12 }}>
              <label className="field">Region
                <select value={region} onChange={(e) => setRegion(e.target.value)}>
                  <option value="all">All regions</option>{regions.map((r) => <option key={r}>{r}</option>)}
                </select>
              </label>
              <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: '0.88rem', minHeight: 44, cursor: 'pointer' }}>
                <input type="checkbox" checked={hideLowPrecision} onChange={(e) => setHideLowPrecision(e.target.checked)} style={{ width: 20, height: 20 }} />
                Hide provinces with low-precision poverty estimates (CV &gt; 20%)
              </label>
            </div>
          </section>
          <p className="note">The score ranks provinces <em>relative to each other</em>. A high rank is a prompt for closer review, not evidence of mismanagement by any LGU.</p>
        </aside>
      </div>
    </>
  );
}

function WeightSlider({ label, k, w, set }: { label: string; k: keyof Weights; w: Weights; set: (w: Weights) => void }) {
  const id = `w-${k}`;
  return (
    <div style={{ display: 'grid', gap: 4, marginBottom: 12 }}>
      <label htmlFor={id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.85rem', fontWeight: 600 }}><span>{label}</span><span>{w[k]}</span></label>
      <input id={id} type="range" min={0} max={3} step={1} value={w[k]} onChange={(e) => set({ ...w, [k]: +e.target.value })} />
    </div>
  );
}

/** Postel's Law (be liberal in what you give back): one click exports the ranking in a format any tool reads. */
function exportCsv(list: ReturnType<typeof useData>['provinces'], bench: ReturnType<typeof useData>['bench']) {
  const rows = [['rank', 'province', 'region', 'poverty_2023_pct', 'poverty_cv_pct', 'ldrrmf_per_capita_2023_php', 'ldrrmf_utilisation_2023', 'exposure_index_illustrative', 'score', 'rationale']];
  list.forEach((p) => rows.push([p.priorityRank, p.name, p.region, p.poverty2023, p.povertyCv2023, p.ldrrmfPerCapita2023, p.ldrrmfUtil2023, Math.round(p.exposure * 100), p.priorityScore.toFixed(3), rationale(p, bench).join(' ')].map(String)));
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'overlap_priorities.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}
