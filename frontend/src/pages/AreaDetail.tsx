import { useMemo } from 'react';
import { useData } from '../state/DataContext';
import { fmtPhp, rationale, suggestedAction, type Province } from '../data/model';
import { MapView } from '../components/MapView';
import { Empty, ErrorState, IllustrativeBadge, Kpi, Loading, PageHead, SourceBadge, Takeaway } from '../components/ui';
import { navigate } from '../state/router';
import { regionSort } from './Overview';

export default function AreaDetail({ id }: { id?: string }) {
  const { status, error, retry, provinces, bench } = useData();
  const sorted = useMemo(() => [...provinces].sort((a, b) => a.name.localeCompare(b.name)), [provinces]);
  const byRegion = useMemo(() => {
    const m = new Map<string, Province[]>();
    sorted.forEach((p) => m.set(p.region, [...(m.get(p.region) ?? []), p]));
    return [...m.entries()].sort((a, b) => regionSort(a[0], b[0]));
  }, [sorted]);
  // Default to the top-priority province, so the page is never empty in a demo
  const p = provinces.find((x) => x.id === id) ?? [...provinces].sort((a, b) => a.priorityRank - b.priorityRank)[0];

  if (status === 'error') return <ErrorState message={error} onRetry={retry} />;
  if (status === 'loading') return <><Loading height={80} /><div style={{ height: 16 }} /><Loading height={400} /></>;
  if (!p) return <Empty>No province data available.</Empty>;

  const reasons = rationale(p, bench);
  const p23 = p.poverty.find((x) => x.year === 2023);
  const l23 = p.ldrrmf.find((x) => x.year === 2023);

  return (
    <>
      <PageHead eyebrow={`Area profile · ${p.region}`} title={p.name} />
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', marginBottom: 'var(--s5)' }}>
        <label className="field">Choose a province
          <select value={p.id} onChange={(e) => navigate({ page: 'area', id: e.target.value })} aria-label="Choose a province">
            {byRegion.map(([r, list]) => <optgroup key={r} label={r}>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
          </select>
        </label>
        <span className="badge badge--data" style={{ fontSize: '0.85rem', padding: '6px 12px' }}>Overlap priority #{p.priorityRank} of {provinces.length}</span>
      </div>

      <Takeaway meta={<><SourceBadge>PSA · BLGF · DPWH</SourceBadge>{p.analogHits.length > 0 && <IllustrativeBadge label="Cyclone analogs: illustrative" />}</>}>
        {suggestedAction(p)}
      </Takeaway>

      <div className="grid grid-4" style={{ marginTop: 'var(--s5)' }}>
        <Kpi label="Poverty incidence 2023" value={p.poverty2023 != null ? `${p.poverty2023}%` : 'n/a'}
          note={p23?.ciLow != null ? `90% CI ${p23.ciLow}–${p23.ciHigh}% · median ${bench.povertyMedian.toFixed(1)}%` : undefined}
          badge={p.lowPrecision ? <span className="badge badge--caution">Low precision (CV {p.povertyCv2023}%)</span> : undefined} />
        <Kpi label="Disaster fund / person" value={p.ldrrmfPerCapita2023 != null ? `₱${p.ldrrmfPerCapita2023.toLocaleString()}` : 'n/a'}
          note={`2023 LDRRMF ${l23 ? fmtPhp(l23.appPhp) : ''} · median ₱${Math.round(bench.budgetMedian)}`} />
        <Kpi label="Share of fund spent" value={p.ldrrmfUtil2023 != null ? `${Math.round(p.ldrrmfUtil2023 * 100)}%` : 'n/a'}
          note={`2023 expenditure ÷ appropriation · median ${Math.round(bench.utilMedian * 100)}%`} />
        <Kpi label="Cyclone exposure index" value={`${Math.round(p.exposure * 100)}/100`}
          note={p.analogHits.length ? `${p.analogHits.length} analog track(s) within 150 km` : 'No analog track within 150 km'}
          badge={<IllustrativeBadge />} />
      </div>

      <div className="grid grid-main" style={{ marginTop: 'var(--s5)' }}>
        <div className="grid" style={{ alignContent: 'start' }}>
          <section className="card" aria-labelledby="why-h">
            <h2 id="why-h" style={{ marginBottom: 12 }}>Why this province ranks #{p.priorityRank}</h2>
            <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 8 }}>{reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            <div className="grid grid-3" style={{ marginTop: 'var(--s4)', gap: 12 }}>
              <Factor label="Poverty" v={p.pPoverty} />
              <Factor label="Budget gap" v={p.pBudgetGap} />
              <Factor label="Exposure" v={p.pExposure} illustrative />
            </div>
          </section>

          <section className="card" aria-labelledby="ldr-h">
            <div className="card__head"><div><h2 id="ldr-h">Disaster fund: budgeted vs spent</h2><p className="card__sub">LDRRMF, all LGUs in the province (HUCs excluded), nominal pesos</p></div><SourceBadge>BLGF LDRRMF 2018–2025</SourceBadge></div>
            {p.ldrrmf.length ? <FundBars data={p.ldrrmf} /> : <Empty>No LDRRMF records for this province.</Empty>}
            <p className="card__sub" style={{ marginTop: 8 }}>FY2025 figures are preliminary (subject to BLGF audit).</p>
          </section>
        </div>

        <aside className="grid" style={{ alignContent: 'start' }}>
          <section className="card" aria-labelledby="loc-h">
            <h2 id="loc-h" style={{ marginBottom: 8 }}>Location</h2>
            <MapView provinces={provinces} metric="priority" selectedId={p.id} height={340} onSelect={(x) => navigate({ page: 'area', id: x.id })}
              dimIds={new Set(provinces.filter((x) => x.id !== p.id).map((x) => x.id))} label={`Map highlighting ${p.name}`} />
            {p.coordsSource === 'fallback' && <p className="card__sub">Location approximate (no geotagged DPWH contracts in BARMM).</p>}
          </section>
          <section className="card" aria-labelledby="pov-h">
            <div className="card__head"><h2 id="pov-h">Poverty trend</h2><SourceBadge>PSA FIES</SourceBadge></div>
            <PovertyTrend p={p} />
          </section>
          <section className="card" aria-labelledby="fc-h">
            <h2 id="fc-h" style={{ marginBottom: 6 }}>National flood-control investment</h2>
            <p style={{ fontSize: '1.4rem', fontWeight: 700 }}>{fmtPhp(p.floodCtrlPhp2016_2026)}</p>
            <p className="card__sub">DPWH flood-control contracts 2016–2026 in this province{p.floodCtrlPerCapita != null ? `, about ₱${p.floodCtrlPerCapita.toLocaleString()} per person` : ''}. Contract value, not outcomes.</p>
          </section>
        </aside>
      </div>
    </>
  );
}

function Factor({ label, v, illustrative }: { label: string; v: number; illustrative?: boolean }) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 600 }}><span>{label}{illustrative ? '*' : ''}</span><span>{Math.round(v * 100)}th pct</span></div>
      <div style={{ height: 10, background: 'var(--surface-2)', borderRadius: 5 }} role="meter" aria-valuenow={Math.round(v * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} percentile`}>
        <div style={{ width: `${v * 100}%`, height: '100%', borderRadius: 5, background: 'var(--risk-4)' }} />
      </div>
    </div>
  );
}

function FundBars({ data }: { data: Province['ldrrmf'] }) {
  const max = Math.max(...data.map((d) => d.appPhp), 1);
  const W = 640, H = 220, bw = (W - 40) / data.length;
  return (
    <figure style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H + 30}`} role="img" aria-label="Bar chart of LDRRMF appropriation and expenditure by year">
        {data.map((d, i) => {
          const x = 20 + i * bw, ha = (d.appPhp / max) * H, he = (d.expPhp / max) * H;
          return (
            <g key={d.year}>
              <rect x={x + 6} y={H - ha} width={bw / 2 - 6} height={ha} fill="#a8c6e4"><title>{`${d.year} budgeted ${fmtPhp(d.appPhp)}`}</title></rect>
              <rect x={x + bw / 2} y={H - he} width={bw / 2 - 6} height={he} fill="#163f73"><title>{`${d.year} spent ${fmtPhp(d.expPhp)}`}</title></rect>
              <text x={x + bw / 2} y={H + 18} textAnchor="middle" fontSize="13" fill="#3b4658">{d.year}</text>
            </g>
          );
        })}
        <line x1="16" x2={W - 16} y1={H} y2={H} stroke="#9aa8ba" />
      </svg>
      <figcaption className="legend" style={{ marginTop: 4 }}>
        <span><span style={{ display: 'inline-block', width: 12, height: 12, background: '#a8c6e4', marginRight: 6, verticalAlign: -1 }} />Budgeted (appropriation)</span>
        <span><span style={{ display: 'inline-block', width: 12, height: 12, background: '#163f73', marginRight: 6, verticalAlign: -1 }} />Spent (expenditure)</span>
        <span>Peak: {fmtPhp(max)}</span>
      </figcaption>
    </figure>
  );
}

function PovertyTrend({ p }: { p: Province }) {
  const pts = p.poverty.filter((x) => x.pct != null);
  if (!pts.length) return <Empty>No poverty estimates.</Empty>;
  const max = Math.max(...pts.map((x) => x.ciHigh ?? x.pct!), 10) * 1.1;
  const W = 320, H = 150;
  const x = (i: number) => 40 + i * ((W - 80) / Math.max(1, pts.length - 1));
  const y = (v: number) => H - (v / max) * (H - 10);
  return (
    <svg viewBox={`0 0 ${W} ${H + 24}`} role="img" aria-label={`Poverty incidence ${pts.map((d) => `${d.year}: ${d.pct}%`).join(', ')}`}>
      <path d={pts.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.pct!)}`).join('')} fill="none" stroke="#12355b" strokeWidth="2.5" />
      {pts.map((d, i) => (
        <g key={d.year}>
          {d.ciLow != null && d.ciHigh != null && <line x1={x(i)} x2={x(i)} y1={y(d.ciLow)} y2={y(d.ciHigh)} stroke="#6a9ecf" strokeWidth="6" strokeLinecap="round" opacity="0.6" />}
          <circle cx={x(i)} cy={y(d.pct!)} r="5" fill="#12355b" />
          <text x={x(i)} y={y(d.pct!) - 12} textAnchor="middle" fontSize="13" fontWeight="700" fill="#0f1b2d">{d.pct}%</text>
          <text x={x(i)} y={H + 18} textAnchor="middle" fontSize="12" fill="#56627a">{d.year}</text>
        </g>
      ))}
      <text x={W - 4} y={12} textAnchor="end" fontSize="10.5" fill="#56627a">bars = 90% CI</text>
    </svg>
  );
}
