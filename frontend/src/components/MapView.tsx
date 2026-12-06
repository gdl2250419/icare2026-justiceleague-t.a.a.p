/**
 * Philippines proportional-symbol map (SVG, d3-geo).
 *
 * Why symbols and not a filled choropleth: the repository ships no province boundary file. Each
 * province is drawn as a circle at the median location of its geotagged DPWH contracts, which is
 * honest about the data we actually have. Circle area is proportional to estimated population.
 * Colour = quintile of the chosen indicator.
 *
 * Jakob's Law: it moves like every web map. Drag to pan, wheel or +/− to zoom around the cursor,
 * arrow keys and +/− keys when focused, and a reset button.
 * Region poverty lens: hovering or clicking a province colours its whole region on the red→green
 * poverty ramp (by national quintile) and dims the rest; the colours only appear while active.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { Feature, MultiPolygon } from 'geojson';
import outline from '../data/generated/ph-outline.json';
import type { Province } from '../data/model';
import type { AnalogCyclone } from '../data/cyclones';
import { classOf, RISK, BUDGET, povertyColor } from '../lib/scales';
import { GestureHint, MapNav, RegionPovertyLegend } from './MapChrome';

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
  /** false = static picture (print summary): no pan, zoom or region lens */
  interactive?: boolean;
}

const W = 520, H = 760;
const HOME = { x: 0, y: 0, w: W, h: H };
type View = typeof HOME;
const MIN_W = W / 8;

export function MapView({ provinces, metric, selectedId, onSelect, tracks = [], height = 640, dimIds, label, interactive = true }: Props) {
  const [hover, setHover] = useState<{ p: Province; x: number; y: number } | null>(null);
  const [view, setView] = useState<View>(HOME);
  const [lockedRegion, setLockedRegion] = useState<string | null>(null);
  /** Clicked province: its region stays coloured and a card offers to open its profile. */
  const [picked, setPicked] = useState<Province | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const { path, proj } = useMemo(() => {
    const f = outline as unknown as Feature<MultiPolygon>;
    const proj = geoMercator().fitExtent([[12, 12], [W - 12, H - 12]], { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[[[116.8, 4.5], [116.8, 21.2], [127, 21.2], [127, 4.5], [116.8, 4.5]]]] /* clockwise ring = the box itself in d3-geo */ } } as Feature<MultiPolygon>);
    return { path: geoPath(proj)(f) ?? '', proj };
  }, []);

  const maxPop = Math.max(...provinces.map((p) => p.popEstK ?? 0), 1);
  const k = W / view.w; // zoom factor
  // symbols grow more slowly than the map when zooming in, so neighbours separate
  const r = (p: Province) => (4 + 16 * Math.sqrt((p.popEstK ?? 0) / maxPop)) / Math.sqrt(k);

  // Draw small circles on top so they stay clickable (Fitts's Law)
  const ordered = [...provinces].sort((a, b) => (b.popEstK ?? 0) - (a.popEstK ?? 0));
  const region = interactive ? (hover?.p.region ?? lockedRegion) : null;

  /* ---------- pan & zoom (viewBox) ---------- */
  /** SVG units per screen pixel, for preserveAspectRatio="xMidYMid meet". */
  const unitsPerPx = useCallback((v: View) => {
    const b = svgRef.current?.getBoundingClientRect();
    return b ? Math.max(v.w / b.width, v.h / b.height) : 1;
  }, []);
  const clamp = (v: View): View => {
    const w = Math.max(MIN_W, Math.min(W, v.w)), h = (w / W) * H;
    return { w, h, x: Math.max(-w * 0.5, Math.min(W - w * 0.5, v.x)), y: Math.max(-h * 0.5, Math.min(H - h * 0.5, v.y)) };
  };
  /** Zoom by factor f (<1 = in) keeping the SVG point (cx, cy) fixed under the cursor. */
  const zoomAt = useCallback((f: number, cx?: number, cy?: number) => {
    setView((v) => {
      const px = cx ?? v.x + v.w / 2, py = cy ?? v.y + v.h / 2;
      const w = Math.max(MIN_W, Math.min(W, v.w * f)), g = w / v.w;
      return clamp({ w, h: (w / W) * H, x: px - (px - v.x) * g, y: py - (py - v.y) * g });
    });
  }, []);
  const toSvg = (clientX: number, clientY: number, v: View) => {
    const b = svgRef.current!.getBoundingClientRect();
    const u = unitsPerPx(v);
    const ox = (b.width - v.w / u) / 2, oy = (b.height - v.h / u) / 2; // letterbox offsets
    return { x: v.x + (clientX - b.left - ox) * u, y: v.y + (clientY - b.top - oy) * u };
  };

  // wheel needs a non-passive listener to stop the page from scrolling
  const viewRef = useRef(view); viewRef.current = view;
  useEffect(() => {
    const el = svgRef.current;
    if (!el || !interactive) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = toSvg(e.clientX, e.clientY, viewRef.current);
      zoomAt(Math.exp(e.deltaY * 0.0015), p.x, p.y);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive, zoomAt]);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!interactive || e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, view, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) { d.moved = true; svgRef.current?.setPointerCapture(e.pointerId); setHover(null); }
    const u = unitsPerPx(d.view);
    setView(clamp({ ...d.view, x: d.view.x - dx * u, y: d.view.y - dy * u }));
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId);
    suppressClick.current = d.moved; // a drag is not a click (the click event fires right after pointerup)
    if (d.moved) setTimeout(() => { suppressClick.current = false; }, 0);
    if (!d.moved && (e.target as Element).tagName !== 'circle') { setLockedRegion(null); setPicked(null); } // click on empty map clears the lens
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!interactive) return;
    const step = view.w * 0.1;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key] && (e.target as Element).tagName === 'svg') { e.preventDefault(); setView((v) => clamp({ ...v, x: v.x + moves[e.key][0], y: v.y + moves[e.key][1] })); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(0.7); }
    else if (e.key === '-') { e.preventDefault(); zoomAt(1.4); }
    else if (e.key === 'Escape' && lockedRegion) { setLockedRegion(null); setPicked(null); }
  };

  const select = (p: Province) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    // Interactive maps: first click colours the region and pins a card; the card opens the profile.
    if (interactive) { setLockedRegion(p.region); setPicked(p); return; }
    onSelect?.(p);
  };

  return (
    <div ref={wrap} style={{ position: 'relative' }}>
      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        style={{ width: '100%', height, maxHeight: height, cursor: interactive ? (drag.current?.moved ? 'grabbing' : 'grab') : undefined, touchAction: interactive ? 'none' : undefined, display: 'block' }}
        role="img"
        tabIndex={interactive ? 0 : undefined}
        aria-label={(label ?? `Map of Philippine provinces coloured by ${METRIC_LABEL[metric]}`) + (interactive ? '. Arrow keys pan, plus and minus zoom.' : '')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={onKeyDown}
      >
        <defs>
          <pattern id="sea" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="#eaf1f8" /><circle cx="1" cy="1" r="0.6" fill="#d5e2ef" /></pattern>
        </defs>
        <rect x={-W} y={-H} width={W * 3} height={H * 3} fill="url(#sea)" />
        <path d={path} fill="#ffffff" stroke="#9aa8ba" strokeWidth={0.8 / k} />
        {tracks.map((t) => {
          const d = t.track.map((pt, i) => { const [x, y] = proj([pt.lon, pt.lat])!; return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join('');
          return <path key={t.id} d={d} fill="none" stroke="#5b2a86" strokeOpacity="0.45" strokeWidth={2 / k} strokeDasharray={`${5 / k} ${4 / k}`}><title>{`${t.name} (${t.localName}) ${t.year}: approximate track`}</title></path>;
        })}
        {region && ordered.filter((p) => p.region === region).map((p) => {
          const [x, y] = proj([p.lon!, p.lat!])!;
          // soft halo so the whole region reads as one coloured area, not just dots
          return <circle key={`h-${p.id}`} cx={x} cy={y} r={r(p) + 14 / Math.sqrt(k)} fill={povertyColor(p.pPoverty)} fillOpacity={0.3} pointerEvents="none" />;
        })}
        {ordered.map((p) => {
          const [x, y] = proj([p.lon!, p.lat!])!;
          const sel = p.id === selectedId;
          const inRegion = region != null && p.region === region;
          const dim = region ? !inRegion : dimIds?.has(p.id);
          return (
            <circle
              key={p.id}
              cx={x} cy={y} r={r(p)}
              fill={inRegion ? povertyColor(p.pPoverty) : colorFor(p, metric)}
              fillOpacity={dim ? 0.18 : 0.92}
              stroke={sel ? '#0f1b2d' : '#ffffff'}
              strokeWidth={(sel ? 3 : 1.2) / k}
              tabIndex={onSelect || interactive ? 0 : -1}
              role={onSelect || interactive ? 'button' : undefined}
              aria-label={`${p.name}, ${p.region}: poverty ${p.poverty2023 ?? 'n/a'}%, disaster fund ₱${p.ldrrmfPerCapita2023 ?? 'n/a'} per person, priority rank ${p.priorityRank}`}
              style={{ cursor: onSelect || interactive ? 'pointer' : 'default', transition: 'fill 300ms, fill-opacity 300ms' }}
              onClick={() => select(p)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); select(p); } }}
              onFocus={() => interactive && setLockedRegion(p.region)}
              onMouseEnter={(e) => {
                if (drag.current?.moved) return;
                const b = wrap.current!.getBoundingClientRect();
                setHover({ p, x: e.clientX - b.left, y: e.clientY - b.top });
              }}
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
        {region && ordered.filter((p) => p.region === region && p.poverty2023 != null).map((p) => {
          const [x, y] = proj([p.lon!, p.lat!])!;
          // the % is printed next to each coloured dot, so colour is never the only cue
          return (
            <text key={`t-${p.id}`} x={x + r(p) + 3 / k} y={y + 4 / k} fontSize={13 / k} fontWeight={700} fill="#0f1b2d" stroke="#fff" strokeWidth={3 / k} paintOrder="stroke" pointerEvents="none">
              {p.poverty2023!.toFixed(0)}%
            </text>
          );
        })}
      </svg>
      {interactive && (
        <>
          <MapNav onZoomIn={() => zoomAt(0.7)} onZoomOut={() => zoomAt(1.4)} onReset={() => { setView(HOME); setLockedRegion(null); setPicked(null); }} />
          <RegionPovertyLegend region={region} />
          {picked && (
            <div className="map-pick" role="status">
              <div><b>{picked.name}</b><span>{picked.region} · Priority #{picked.priorityRank} · Poverty {picked.poverty2023 != null ? `${picked.poverty2023.toFixed(1)}%` : 'n/a'}</span></div>
              {onSelect && picked.id !== selectedId && <button type="button" className="btn btn--primary" onClick={() => onSelect(picked)}>Open profile →</button>}
              <button type="button" className="map-pick__close" onClick={() => { setPicked(null); setLockedRegion(null); }} aria-label="Clear selection">×</button>
            </div>
          )}
          <GestureHint />
        </>
      )}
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
