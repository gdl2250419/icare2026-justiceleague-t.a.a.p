/**
 * Flat SVG map of the 18 regions (/api/regions), coloured by the backend's priority class.
 * Used where a 3D globe would be too heavy (print, the summary sheet). The outlines are the
 * backend's region boundaries; the colours are its classes. Nothing is computed here.
 */
import { useMemo } from 'react';
import { geoArea, geoMercator, geoPath } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import { CLASS_STYLE, type RegionView } from '../api/model';
import type { RegionsResponse } from '../api/contract.gen';

export function RegionMap({ geo, regions, height = 420, onPick, paint }: {
  geo: RegionsResponse; regions: RegionView[]; height?: number; onPick?: (psgc: string) => void;
  /** colour and label per region instead of the priority class (e.g. the simulated storm's risk) */
  paint?: Map<string, { color: string; label: string }>;
}) {
  const width = Math.round(height * 0.72);
  const byId = useMemo(() => new Map(regions.map((r) => [r.psgc, r])), [regions]);
  const paths = useMemo(() => {
    const fc: FeatureCollection = { type: 'FeatureCollection', features: (geo as unknown as FeatureCollection).features.map(d3Winding) };
    const proj = geoMercator().fitSize([width, height], fc);
    const path = geoPath(proj);
    // crop the drawing area to the islands' own outline (plus a hairline for the stroke), so the
    // map is centred by its shape, not by a fixed box with empty sides
    const [[x0, y0], [x1, y1]] = path.bounds(fc);
    const box = [x0 - 2, y0 - 2, x1 - x0 + 4, y1 - y0 + 4].map((n) => +n.toFixed(1));
    return { box, list: geo.features.map((f, i) => ({ id: f.properties.region_psgc, short: f.properties.region_short, d: path(fc.features[i]) ?? '' })) };
  }, [geo, width, height]);
  return (
    <svg viewBox={paths.box.join(' ')} width="100%" style={{ maxHeight: height }} role="img" aria-label={paint ? 'Map of the 18 regions coloured by storm risk' : 'Map of the 18 regions coloured by priority class'}>
      {paths.list.map((p) => {
        const r = byId.get(p.id);
        const cls = r?.priority.priority_classification ?? 'Unclassified';
        const own = paint?.get(p.id);
        return (
          <path key={p.id} d={p.d} fill={own?.color ?? CLASS_STYLE[cls].color} stroke="#ffffff" strokeWidth={0.8}
            style={onPick ? { cursor: 'pointer' } : undefined} onClick={onPick ? () => onPick(p.id) : undefined}>
            <title>{own ? `${p.short}: ${own.label}` : `${p.short}: ${cls}${r?.priority.priority_score != null ? `, score ${r.priority.priority_score.toFixed(1)}` : ''}`}</title>
          </path>
        );
      })}
    </svg>
  );
}

/**
 * d3-geo reads a ring's winding as its inside: a polygon wound the RFC 7946 way (counter-clockwise)
 * becomes "the whole globe minus the region", which wrecks fitSize. Rings are reversed for drawing
 * only, per polygon, when the polygon covers more than a hemisphere. Coordinates are unchanged.
 */
function d3Winding(f: Feature): Feature {
  const fix = (rings: Position[][]): Position[][] =>
    geoArea({ type: 'Polygon', coordinates: rings }) > 2 * Math.PI ? rings.map((r) => [...r].reverse()) : rings;
  const g = f.geometry as Geometry;
  if (g?.type === 'Polygon') return { ...f, geometry: { ...g, coordinates: fix(g.coordinates) } };
  if (g?.type === 'MultiPolygon') return { ...f, geometry: { ...g, coordinates: g.coordinates.map(fix) } };
  return f;
}
