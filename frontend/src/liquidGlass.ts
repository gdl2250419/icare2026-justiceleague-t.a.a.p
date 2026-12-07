/**
 * Dynamic light for the Liquid Glass material (styles/liquid-glass.css): a soft highlight that
 * follows the pointer across a glass pane, so the surface responds to interaction the way Apple's
 * material does. One passive listener for the whole page, at most one update per frame; only the
 * pane under the pointer is touched. Off for touch-only devices and when Reduce Motion is on.
 */
const GLASS = '.card, .note, .state, .nav';

export function startLiquidGlassLight(): void {
  if (typeof window === 'undefined') return;
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let lit: HTMLElement | null = null;
  let frame = 0;
  let last: PointerEvent | null = null;

  const dim = () => { if (lit) { lit.style.setProperty('--lg-light', '0'); lit = null; } };
  const update = () => {
    frame = 0;
    const e = last;
    if (!e || !fine.matches || still.matches) { dim(); return; }
    const pane = (e.target instanceof Element ? e.target.closest(GLASS) : null) as HTMLElement | null;
    if (pane !== lit) dim();
    if (!pane) return;
    const r = pane.getBoundingClientRect();
    pane.style.setProperty('--lg-x', `${e.clientX - r.left}px`);
    pane.style.setProperty('--lg-y', `${e.clientY - r.top}px`);
    pane.style.setProperty('--lg-light', '1');
    lit = pane;
  };

  window.addEventListener('pointermove', (e) => { last = e; if (!frame) frame = requestAnimationFrame(update); }, { passive: true });
  document.addEventListener('pointerleave', dim);
  window.addEventListener('blur', dim);
}
