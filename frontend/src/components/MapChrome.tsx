/**
 * Map controls. Jakob's Law: zoom +/− and a reset button stacked at the right edge, exactly where
 * people expect them from Google Maps and similar apps.
 */

export function MapNav({ onZoomIn, onZoomOut, onReset, dark = false, children }: { onZoomIn: () => void; onZoomOut: () => void; onReset: () => void; dark?: boolean; children?: React.ReactNode }) {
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
      {children /* extra map toggles join the same stack (Common Region) */}
    </div>
  );
}
