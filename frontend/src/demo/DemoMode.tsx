/**
 * Guided demo mode: an auto-playing walkthrough of about 4 minutes for the live presentation.
 *
 * Inspired by guided map tours: a caption card, plus prev / pause (with a progress ring) / next.
 * Each step navigates to a route, spotlights one element (via data-demo="…") and can send a
 * command to the simulation. Keys: ← / → change step, P pauses, Esc exits.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { navigate, type Route } from '../state/router';
import type { SimCommand } from '../pages/Simulation';
import { useData } from '../state/DataContext';
import './demo.css';

interface Step { route: Route | ((top: string) => Route); spot?: string; title: string; body: string; seconds: number; sim?: SimCommand; }

const STEPS: Step[] = [
  { route: { page: 'overview' }, title: 'Where budget gaps, poverty and cyclone risk overlap',
    body: 'Policy makers ask four questions: where is the risk, who is affected, what should we fund first, and how sure are we? This tool answers each one from official PSA and BLGF data.', seconds: 20 },
  { route: { page: 'overview' }, spot: 'map', title: 'One map, four lenses',
    body: 'Each circle is a province, sized by population. Darker means a stronger overlap of poverty, low disaster funding per person and cyclone exposure. Dashed lines are historical typhoon tracks.', seconds: 22 },
  { route: { page: 'explorer' }, spot: 'scatter', title: 'Link 1: does disaster funding follow poverty?',
    body: 'No. Disaster funding per person barely varies with poverty. The law sets local disaster funds at 5% of local income, so poorer provinces do not get more per person, even though their needs are higher.', seconds: 26 },
  { route: { page: 'explorer' }, spot: 'scatter', title: 'Honest about uncertainty',
    body: 'Every link is tested with rank correlation and labelled plainly: none, weak, moderate or strong. Correlation is not causation, and the exposure links are marked as illustrative.', seconds: 18 },
  { route: { page: 'priorities' }, spot: 'ranking', title: 'Where to act first',
    body: 'Provinces are ranked by how strongly the three factors overlap. Each row gives a data-generated rationale and a modest suggested first step: fund adequacy, absorptive capacity, preparedness or social protection.', seconds: 24 },
  { route: { page: 'priorities' }, spot: 'weights', title: 'Published, adjustable decision rules',
    body: 'Weights are open. Reviewers can stress-test the ranking under different value judgements and check that the top areas stay robust.', seconds: 16 },
  { route: (top) => ({ page: 'area', id: top }), title: 'Area profile',
    body: 'For any province: poverty with confidence intervals, disaster funds budgeted against spent, flood-control investment, and the historical storms that passed nearby.', seconds: 22 },
  { route: { page: 'simulation' }, spot: 'sim-stage', title: 'Cyclone simulation',
    body: 'A hypothetical super typhoon follows a Haiyan-like path, inside an uncertainty cone. This is a scenario built from historical analogs, not a forecast.', seconds: 30,
    sim: { action: 'play', scenario: 'ev-approach', analog: 'haiyan-2013', t: 0 } },
  { route: { page: 'simulation' }, spot: 'sim-impact', title: 'Most exposed, least resourced',
    body: 'As the storm moves, the panel lists the provinces in its path, ranked by overlap: how poor they are, and whether their disaster fund per person is below the national median.', seconds: 24 },
  { route: { page: 'summary' }, title: 'Executive summary',
    body: 'The bottom line on one page, ready to export as PDF: findings, priority areas, recommendations, and the limits of the data.', seconds: 22 },
];

export function DemoMode({ onExit }: { onExit: () => void }) {
  const { provinces } = useData();
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const step = STEPS[i];
  const total = STEPS.reduce((s, x) => s + x.seconds, 0);
  const top = [...provinces].sort((a, b) => a.priorityRank - b.priorityRank)[0]?.id ?? '';
  const dialog = useRef<HTMLDivElement>(null);

  // enter step: navigate, spotlight, command the simulation
  useEffect(() => {
    setElapsed(0);
    const r = typeof step.route === 'function' ? step.route(top) : step.route;
    navigate(r);
    let spotEl: Element | null = null;
    const t1 = window.setTimeout(() => {
      if (step.spot) {
        spotEl = document.querySelector(`[data-demo="${step.spot}"]`);
        spotEl?.classList.add('demo-spot');
        spotEl?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      }
      if (step.sim) window.dispatchEvent(new CustomEvent<SimCommand>('sim:command', { detail: step.sim }));
    }, 450); // allow lazy pages (simulation) to mount
    return () => { clearTimeout(t1); document.querySelectorAll('.demo-spot').forEach((el) => el.classList.remove('demo-spot')); };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = useCallback(() => setI((n) => { if (n >= STEPS.length - 1) { onExit(); return n; } return n + 1; }), [onExit]);
  const prev = useCallback(() => setI((n) => Math.max(0, n - 1)), []);

  // timer
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => setElapsed((e) => e + 0.1), 100);
    return () => clearInterval(id);
  }, [paused]);
  useEffect(() => { if (elapsed >= step.seconds) next(); }, [elapsed, step.seconds, next]);

  // keys
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onExit();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key.toLowerCase() === 'p') setPaused((p) => !p);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [next, prev, onExit]);

  useEffect(() => () => { window.dispatchEvent(new CustomEvent<SimCommand>('sim:command', { detail: { action: 'pause' } })); }, []);

  const frac = Math.min(1, elapsed / step.seconds);
  const C = 2 * Math.PI * 25;
  const before = STEPS.slice(0, i).reduce((s, x) => s + x.seconds, 0);

  return (
    <div className="demo-overlay" role="dialog" aria-modal="false" aria-label="Guided demo" ref={dialog}>
      <div className="demo-card" aria-live="polite">
        <div className="demo-card__meta">
          <span className="eyebrow">Guided demo · step {i + 1} of {STEPS.length}</span>
          <span>{fmt(before + elapsed)} / {fmt(total)}</span>
        </div>
        <h2>{step.title}</h2>
        <p>{step.body}</p>
      </div>
      {/* Fitts's Law: large, centred controls at the bottom edge */}
      <div className="demo-controls">
        <button className="demo-btn" onClick={prev} disabled={i === 0} aria-label="Previous step">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M13 4 7 10l6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
        </button>
        <button className="demo-btn demo-btn--main" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Resume demo' : 'Pause demo'}>
          <svg width="60" height="60" viewBox="0 0 60 60" aria-hidden="true" className="demo-ring">
            <circle cx="30" cy="30" r="25" fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="3" />
            <circle cx="30" cy="30" r="25" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} transform="rotate(-90 30 30)" strokeLinecap="round" />
          </svg>
          {paused
            ? <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M5 2v14l11-7z" fill="currentColor" /></svg>
            : <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="3" y="2" width="4" height="14" fill="currentColor" /><rect x="11" y="2" width="4" height="14" fill="currentColor" /></svg>}
        </button>
        <button className="demo-btn" onClick={next} aria-label="Next step">
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
        </button>
        <button className="demo-exit" onClick={onExit}>Exit demo <kbd>Esc</kbd></button>
      </div>
    </div>
  );
}
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
