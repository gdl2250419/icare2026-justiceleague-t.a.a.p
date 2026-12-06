/**
 * Philippines proportional-symbol map (SVG, d3-geo).
 *
 * Why symbols and not a filled choropleth: the repository ships no province boundary file. Each
 * province is drawn as a circle at the median location of its geotagged DPWH contracts, which is
 * honest about the data we actually have. Circle area is proportional to estimated population.
 * Colour = quintile of the chosen indicator.
 */
import { useMemo, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { Feature, MultiPolygon } from 'geojson';
import outline from '../data/generated/ph-outline.json';
import type { Province } from '../data/model';
import type { AnalogCyclone } from '../data/cyclones';
import { classOf, RISK, BUDGET } from '../lib/scales';

export type MapMetric = 'priority' | 'poverty' | 'budget' | 'exposure';

export const METRIC_LABEL: Record<MapMetric, string> = {
  priority: 'Overlap priority score',
  poverty: 'Poverty incidence (2023)',
  budget: 'Disaster fund per person (2023)',
  exposure: 'Cyclone exposure (illustrative)',
};

/** Value in 0..1 where higher means worse (darker). Budget uses the budget-gap percentile. */
export function metricValue(p: Province, m: MapMetric) {
  switch (m) {
    case 'priority': return p.priorityScore;
    case 'poverty': return p.pPoverty;
    case 'budget': return 1 - p.pBudgetGap; // percentile of budget itself; drawn on the blue ramp
    case 'exposure': return p.pExposure;
  }
}
export const colorFor = (p: Province, m: MapMetric) => (m === 'budget' ? BUDGET : RISK)[classOf(metricValue(p, m))];

interface Props {
  provinces: Province[];
  metric: MapMetric;
  selectedId?: string;
  onSelect?: (p: Province) => void;
  tracks?: AnalogCyclone[];
  height?: number;
  dimIds?: Set<string>;
  label?: string;
}

const W = 520, H = 760;

export function MapView({ provinces, metric, selectedId, onSelect, tracks = [], height = 640, dimIds, label }: Props) {
  const [hover, setHover] = useState<{ p: Province; x: number; y: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const { path, proj } = useMemo(() => {
    const f = outline as unknown as Feature<MultiPolygon>;
    const proj = geoMercator().fitExtent([[12, 12], [W - 12, H - 12]], { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[[[116.8, 4.5], [116.8, 21.2], [127, 21.2], [127, 4.5], [116.8, 4.5]]]] /* clockwise ring = the box itself in d3-geo */ } } as Feature<MultiPolygon>);
    return { path: geoPath(proj)(f) ?? '', proj };
  }, []);

  const maxPop = Math.max(...provinces.map((p) => p.popEstK ?? 0), 1);
  const r = (p: Province) => 4 + 16 * Math.sqrt((p.popEstK ?? 0) / maxPop);

  // Draw small circles on top so they stay clickable (Fitts's Law)
  const ordered = [...provinces].sort((a, b) => (b.popEstK ?? 0) - (a.popEstK ?? 0));

  return (
    <div ref={wrap} style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height, maxHeight: height }} role="img" aria-label={label ?? `Map of Philippine provinces coloured by ${METRIC_LABEL[metric]}`}>
        <defs>
          <pattern id="sea" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#eaf1f8" /><circle cx="1" cy="1" r="0.6" fill="#d5e2ef" /></pattern>
        </defs>
        <rect width={W} height={H} fill="url(#sea)" rx="12" />
        <path d={path} fill="#ffffff" stroke="#9aa8ba" strokeWidth="0.8" />
        {tracks.map((t) => {
          const d = t.track.map((pt, i) => { const [x, y] = proj([pt.lon, pt.lat])!; return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join('');
          return <path key={t.id} d={d} fill="none" stroke="#5b2a86" strokeOpacity="0.45" strokeWidth="2" strokeDasharray="5 4"><title>{`${t.name} (${t.localName}) ${t.year}: approximate track`}</title></path>;
        })}
        {ordered.map((p) => {
          const [x, y] = proj([p.lon!, p.lat!])!;
          const sel = p.id === selectedId;
          const dim = dimIds?.has(p.id);
          return (
            <circle
              key={p.id}
              cx={x} cy={y} r={r(p)}
              fill={colorFor(p, metric)}
              fillOpacity={dim ? 0.18 : 0.92}
              stroke={sel ? '#0f1b2d' : '#ffffff'}
              strokeWidth={sel ? 3 : 1.2}
              tabIndex={onSelect ? 0 : -1}
              role={onSelect ? 'button' : undefined}
              aria-label={`${p.name}: poverty ${p.poverty2023 ?? 'n/a'}%, disaster fund ₱${p.ldrrmfPerCapita2023 ?? 'n/a'} per person, priority rank ${p.priorityRank}`}
              style={{ cursor: onSelect ? 'pointer' : 'default', transition: 'fill 300ms' }}
              onClick={() => onSelect?.(p)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(p); } }}
              onMouseEnter={(e) => {
                const b = wrap.current!.getBoundingClientRect();
                setHover({ p, x: e.clientX - b.left, y: e.clientY - b.top });
              }}
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
      </svg>
      {hover && (
        <div className="tooltip" style={{ left: Math.min(hover.x + 14, (wrap.current?.clientWidth ?? 400) - 240), top: hover.y + 14 }}>
          <b>{hover.p.name}</b>
          {hover.p.region} · Priority #{hover.p.priorityRank}<br />
          Poverty: {hover.p.poverty2023 ?? 'n/a'}%{hover.p.lowPrecision ? ' (low precision)' : ''}<br />
          Disaster fund: ₱{hover.p.ldrrmfPerCapita2023?.toLocaleString() ?? 'n/a'} / person<br />
          Exposure (illus.): {(hover.p.exposure * 100).toFixed(0)}/100
        </div>
      )}
    </div>
  );
}
