/**
 * Accessible SVG scatter plot with median quadrant lines and an optional OLS trend line.
 * The shaded "concern" quadrant makes the policy reading immediate: points there are worse on both axes.
 */
import { useMemo, useRef, useState } from 'react';
import { linearFit, median } from '../lib/stats';

export interface ScatterPoint { id: string; x: number; y: number; label: string; color: string; r?: number; detail?: string }

interface Props {
  points: ScatterPoint[];
  xLabel: string; yLabel: string;
  xFormat?: (v: number) => string; yFormat?: (v: number) => string;
  logX?: boolean;
  /** which quadrant to shade: x side and y side that count as "worse" */
  concern?: { x: 'low' | 'high'; y: 'low' | 'high'; label: string };
  selectedId?: string;
  onSelect?: (id: string) => void;
  labelIds?: Set<string>;
  height?: number;
  trend?: boolean;
}

const W = 720, H = 460, M = { l: 64, r: 20, t: 20, b: 54 };

export function Scatter({ points, xLabel, yLabel, xFormat = String, yFormat = String, logX, concern, selectedId, onSelect, labelIds, height = 460, trend = true }: Props) {
  const [hover, setHover] = useState<ScatterPoint | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const s = useMemo(() => {
    const tx = (v: number) => (logX ? Math.log10(Math.max(v, 1)) : v);
    const xs = points.map((p) => tx(p.x)), ys = points.map((p) => p.y);
    const pad = (a: number, b: number) => [a - (b - a) * 0.04, b + (b - a) * 0.04];
    const [x0, x1] = pad(Math.min(...xs), Math.max(...xs));
    const [, y1] = pad(0, Math.max(...ys));
    const sx = (v: number) => M.l + ((tx(v) - x0) / (x1 - x0)) * (W - M.l - M.r);
    const sy = (v: number) => H - M.b - (v / y1) * (H - M.t - M.b);
    const fit = linearFit(xs, ys);
    const mx = median(points.map((p) => p.x)), my = median(ys);
    // ticks
    const xt: number[] = [];
    if (logX) { for (const v of [100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000]) if (tx(v) >= x0 && tx(v) <= x1) xt.push(v); }
    else { const step = niceStep((x1 - x0) / 6); for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) xt.push(v); }
    const yStep = niceStep(y1 / 5); const yt: number[] = []; for (let v = 0; v <= y1; v += yStep) yt.push(v);
    return { sx, sy, fit, mx, my, xt, yt, x0, x1, tx };
  }, [points, logX]);

  if (!points.length) return null;
  const { sx, sy, fit, mx, my, xt, yt, x0, x1 } = s;
  const qx0 = concern?.x === 'low' ? M.l : sx(mx), qx1 = concern?.x === 'low' ? sx(mx) : W - M.r;
  const qy0 = concern?.y === 'high' ? M.t : sy(my), qy1 = concern?.y === 'high' ? sy(my) : H - M.b;
  const yAt = (xt_: number) => fit.slope * xt_ + fit.intercept;
  const sxRaw = (t: number) => M.l + ((t - x0) / (x1 - x0)) * (W - M.l - M.r);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height, maxHeight: height }} role="img" aria-label={`Scatter plot of ${yLabel} against ${xLabel}, ${points.length} provinces`}>
        {concern && <rect x={qx0} y={qy0} width={qx1 - qx0} height={qy1 - qy0} fill="#c2502b" fillOpacity="0.07" />}
        {concern && <text x={concern.x === 'low' ? qx0 + 8 : qx1 - 8} y={concern.y === 'high' ? qy0 + 18 : qy1 - 8} textAnchor={concern.x === 'low' ? 'start' : 'end'} fontSize="12.5" fontWeight="700" fill="#7f2418">{concern.label}</text>}
        {yt.map((v) => <g key={v}><line x1={M.l} x2={W - M.r} y1={sy(v)} y2={sy(v)} stroke="#e3e7ee" /><text x={M.l - 8} y={sy(v) + 4} textAnchor="end" fontSize="12" fill="#56627a">{yFormat(v)}</text></g>)}
        {xt.map((v) => <text key={v} x={sx(v)} y={H - M.b + 18} textAnchor="middle" fontSize="12" fill="#56627a">{xFormat(v)}</text>)}
        <line x1={M.l} x2={W - M.r} y1={H - M.b} y2={H - M.b} stroke="#9aa8ba" />
        {/* median reference lines */}
        <line x1={sx(mx)} x2={sx(mx)} y1={M.t} y2={H - M.b} stroke="#56627a" strokeDasharray="3 4" />
        <line x1={M.l} x2={W - M.r} y1={sy(my)} y2={sy(my)} stroke="#56627a" strokeDasharray="3 4" />
        <text x={sx(mx) + 4} y={M.t + 10} fontSize="11" fill="#56627a">median</text>
        {trend && <line x1={sxRaw(x0)} y1={sy(Math.max(0, yAt(x0)))} x2={sxRaw(x1)} y2={sy(Math.max(0, yAt(x1)))} stroke="#12355b" strokeWidth="2" strokeOpacity="0.7"><title>Least-squares trend line</title></line>}
        <text x={(M.l + W - M.r) / 2} y={H - 10} textAnchor="middle" fontSize="13" fontWeight="600" fill="#3b4658">{xLabel}{logX ? ' (log scale)' : ''}</text>
        <text transform={`translate(16 ${(M.t + H - M.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize="13" fontWeight="600" fill="#3b4658">{yLabel}</text>
        {points.map((p) => {
          const sel = p.id === selectedId;
          return (
            <g key={p.id}>
              <circle cx={sx(p.x)} cy={sy(p.y)} r={(p.r ?? 6) + (sel ? 2 : 0)} fill={p.color} stroke={sel ? '#0f1b2d' : '#fff'} strokeWidth={sel ? 2.5 : 1}
                tabIndex={onSelect ? 0 : -1} role={onSelect ? 'button' : undefined} aria-label={`${p.label}: ${xLabel} ${xFormat(p.x)}, ${yLabel} ${yFormat(p.y)}`}
                style={{ cursor: onSelect ? 'pointer' : 'default' }}
                onMouseEnter={() => setHover(p)} onMouseLeave={() => setHover(null)}
                onClick={() => onSelect?.(p.id)} onKeyDown={(e) => { if (e.key === 'Enter') onSelect?.(p.id); }} />
              {(labelIds?.has(p.id) || sel) && <text x={sx(p.x) + 9} y={sy(p.y) - 7} fontSize="12" fontWeight="600" fill="#0f1b2d" paintOrder="stroke" stroke="#fff" strokeWidth="3">{p.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="tooltip" style={{ left: `${(sx(hover.x) / W) * 100}%`, top: `${(sy(hover.y) / H) * 100}%`, transform: 'translate(12px, 12px)' }}>
          <b>{hover.label}</b>{xLabel}: {xFormat(hover.x)}<br />{yLabel}: {yFormat(hover.y)}{hover.detail && <><br />{hover.detail}</>}
        </div>
      )}
    </div>
  );
}

function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}
