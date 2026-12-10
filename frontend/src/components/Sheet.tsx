/**
 * Bottom-sheet behaviour for the map's panels on phones (≤720 px wide). Presentational only: the
 * panel and its content stay exactly as on larger screens, where the handle is hidden and the
 * state classes have no styles (see landing.css "bottom sheets").
 *
 * Three heights (progressive disclosure): peek (name, classification, headline numbers), half
 * (tabs and the main facts) and full (everything, scrolling inside the sheet). Tap the handle to
 * step up (from full it drops back to peek), or swipe it up or down. The map, the storm and the
 * playback position are untouched.
 */
import { useRef } from 'react';
import { ORDER, type SheetState } from './useSheet';

export function SheetHandle({ state, setState, label, hint }: { state: SheetState; setState: (s: SheetState) => void; label: string; hint?: string }) {
  const startY = useRef<number | null>(null);
  const swiped = useRef(false);
  const i = ORDER.indexOf(state);
  const step = (d: number) => setState(ORDER[Math.max(0, Math.min(ORDER.length - 1, i + d))]);
  const next = state === 'full' ? 'Show less' : 'Show more';
  return (
    <button type="button" className="sheet__handle" aria-expanded={state !== 'peek'} aria-label={`${next} of ${label}`}
      onClick={() => { if (swiped.current) { swiped.current = false; return; } setState(state === 'full' ? 'peek' : ORDER[i + 1]); }}
      onPointerDown={(e) => { startY.current = e.clientY; }}
      onPointerUp={(e) => {
        if (startY.current == null) return;
        const dy = e.clientY - startY.current;
        startY.current = null;
        if (Math.abs(dy) > 30) { swiped.current = true; step(dy < 0 ? 1 : -1); }
      }}>
      <span className="sheet__grip" aria-hidden="true" />
      {hint && state === 'peek' && (
        <span className="sheet__hint" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 14 14"><path d="M3 9l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          {hint}
        </span>
      )}
    </button>
  );
}
