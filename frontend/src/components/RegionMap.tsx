/**
 * Flat SVG map of the 18 regions (/api/regions), coloured by the backend's priority class.
 * Used where a 3D globe would be too heavy (print, the summary sheet). The outlines are the
 * backend's region boundaries; the colours are its classes. Nothing is computed here.
 */
import { useMemo } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { FeatureCollection } from 'geojson';
import { CLASS_STYLE, type RegionView } from '../api/model';
import type { RegionsResponse } from '../api/contract.gen';

export function RegionMap({ geo, regions, height = 420, onPick }: { geo: RegionsResponse; regions: RegionView[]; height?: number; onPick?: (psgc: string) => void }) {
  const width = Math.round(height * 0.72);
  const byId = useMemo(() => new Map(regions.map((r) => [r.psgc, r])), [regions]);
  const paths = useMemo(() => {
    const fc = geo as unknown as FeatureCollection;
    const proj = geoMercator().fitSize([width, height], fc);
    const path = geoPath(proj);
    return geo.features.map((f, i) => ({ id: f.properties.region_psgc, short: f.properties.region_short, d: path(fc.features[i]) ?? '' }));
  }, [geo, width, height]);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={{ maxHeight: height }} role="img" aria-label="Map of the 18 regions coloured by priority class">
      {paths.map((p) => {
        const r = byId.get(p.id);
        const cls = r?.priority.priority_classification ?? 'Unclassified';
        return (
          <path key={p.id} d={p.d} fill={CLASS_STYLE[cls].color} stroke="#ffffff" strokeWidth={0.8}
            style={onPick ? { cursor: 'pointer' } : undefined} onClick={onPick ? () => onPick(p.id) : undefined}>
            <title>{`${p.short}: ${cls}${r?.priority.priority_score != null ? `, score ${r.priority.priority_score.toFixed(1)}` : ''}`}</title>
          </path>
        );
      })}
    </svg>
  );
}
