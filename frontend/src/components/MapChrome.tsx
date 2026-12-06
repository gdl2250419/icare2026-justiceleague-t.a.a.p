/**
 * Map chrome shared by every map (2D and 3D).
 * Jakob's Law: zoom +/− and a reset button stacked at the right edge, plus a short gesture hint,
 * exactly where people expect them from Google Maps and similar apps.
 */
import { POVERTY } from '../lib/scales';

export function MapNav({ onZoomIn, onZoomOut, onReset, dark = false }: { onZoomIn: () => void; onZoomOut: () => void; onReset: () => void; dark?: boolean }) {
  return (
    <div className={`map-nav${dark ? ' map-nav--dark' : ''}`} role="group" aria-label="Map controls">
      <button type="button" onClick={onZoomIn} aria-label="Zoom in" title="Zoom in">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      <button type="button" onClick={onZoomOut} aria-label="Zoom out" title="Zoom out">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      <button type="button" onClick={onReset} aria-label="Reset view" title="Reset view">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 10.5 8 8 14.5 5.5 8z" fill="currentColor" opacity=".35" /><path d="M8 1.5 10.5 8h-5z" fill="#d73027" /></svg>
      </button>
    </div>
  );
}

export function GestureHint({ three = false, dark = false }: { three?: boolean; dark?: boolean }) {
  return (
    <p className={`map-hint${dark ? ' map-hint--dark' : ''}`}>
      Drag to move · {three ? 'Right-drag to tilt · ' : ''}Scroll to zoom · Hover or click a province to colour its region by poverty
    </p>
  );
}

/** Shown only while a region is hovered or selected, because the poverty colours only appear then. */
export function RegionPovertyLegend({ region, dark = false }: { region: string | null; dark?: boolean }) {
  if (!region) return null;
  return (
    <div className={`region-legend${dark ? ' region-legend--dark' : ''}`} role="status">
      <strong>Poverty in {region}</strong>
      <span className="region-legend__ramp" aria-hidden="true">{[...POVERTY].reverse().map((c) => <i key={c} style={{ background: c }} />)}</span>
      <span className="region-legend__ends"><span>Poorest</span><span>Least poor</span></span>
      <small>Colour = national quintile of 2023 poverty incidence (PSA)</small>
    </div>
  );
}
