/**
 * 2D fallback for the cyclone simulation (SVG). Used when WebGL is unavailable, when the context
 * is lost, or when the presenter chooses "2D". It shows the same information: cone, track,
 * current position, wind radius and highlighted provinces.
 */
import { useMemo } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { Feature, MultiPolygon } from 'geojson';
import outline from '../data/generated/ph-outline.json';
import type { TrackPoint } from '../data/cyclones';
import type { Province } from '../data/model';
import { interpolateTrack, windRadiusKm } from '../lib/geo';
import { RISK, classOf } from '../lib/scales';
import { conePolygon } from './track';

const W = 760, H = 640;

export function Cyclone2D({ track, analog, t, provinces, hitIds, showCone }: { track: TrackPoint[]; analog?: TrackPoint[]; t: number; provinces: Province[]; hitIds: Set<string>; showCone: boolean }) {
  const { proj, land } = useMemo(() => {
    const proj = geoMercator().center([123.5, 12.5]).scale(2600).translate([W / 2, H / 2]);
    return { proj, land: geoPath(proj)(outline as unknown as Feature<MultiPolygon>) ?? '' };
  }, []);
  const cone = useMemo(() => {
    const ring = conePolygon(track);
    return ring.map(([lon, lat], i) => { const [x, y] = proj([lon, lat])!; return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join('') + 'Z';
  }, [track, proj]);
  const line = (pts: TrackPoint[]) => pts.map((p, i) => { const [x, y] = proj([p.lon, p.lat])!; return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join('');
  const now = interpolateTrack(track, t);
  const [cx, cy] = proj([now.lon, now.lat])!;
  const [, ry] = proj([now.lon, now.lat + windRadiusKm(now.wind) / 110.57])!;
  const done = [...track.filter((p) => p.t <= t), now];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: '100%' }} role="img" aria-label={`2D cyclone simulation map, storm at ${now.lat.toFixed(1)}°N ${now.lon.toFixed(1)}°E`}>
      <rect width={W} height={H} fill="#e8eff6" />
      <path d={land} fill="#f7f4ee" stroke="#8f9cad" />
      {showCone && <path d={cone} fill="#5b2a86" fillOpacity="0.14" stroke="#5b2a86" strokeOpacity="0.4" />}
      {analog && <path d={line(analog)} fill="none" stroke="#0b7268" strokeWidth="2" strokeDasharray="4 4" />}
      <path d={line(track)} fill="none" stroke="#5b2a86" strokeWidth="2" strokeDasharray="6 5" />
      <path d={line(done)} fill="none" stroke="#5b2a86" strokeWidth="4" />
      {provinces.map((p) => {
        const [x, y] = proj([p.lon!, p.lat!])!;
        const hit = hitIds.has(p.id);
        return <circle key={p.id} cx={x} cy={y} r={hit ? 8 : 5} fill={RISK[classOf(p.priorityScore)]} stroke={hit ? '#5b2a86' : '#fff'} strokeWidth={hit ? 3 : 1} />;
      })}
      <circle cx={cx} cy={cy} r={Math.abs(cy - ry)} fill="#3672ae" fillOpacity="0.12" stroke="#3672ae" strokeDasharray="3 3" />
      <g transform={`translate(${cx} ${cy})`}>
        <circle r="14" fill="#fff" stroke="#5b2a86" strokeWidth="3" />
        <path d="M0 -10 A10 10 0 0 1 10 0 M0 10 A10 10 0 0 1 -10 0" fill="none" stroke="#5b2a86" strokeWidth="3" />
      </g>
    </svg>
  );
}
