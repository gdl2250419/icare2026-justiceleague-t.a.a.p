import { lazy, Suspense, useEffect, useState } from 'react';
import { DataProvider, useData } from './state/DataContext';
import { href, useRoute, type Route } from './state/router';
import { Loading } from './components/ui';
import { DemoMode } from './demo/DemoMode';
import Landing from './pages/Landing';
import Overview from './pages/Overview';
import Explorer from './pages/Explorer';
import AreaDetail from './pages/AreaDetail';
import Priorities from './pages/Priorities';
import Summary from './pages/Summary';
import Method from './pages/Method';

// three.js is only loaded when the simulation opens, which keeps first paint fast (Doherty Threshold).
// It is preloaded right after the first render, so the live demo never waits on it.
const loadSimulation = () => import('./pages/Simulation');
const Simulation = lazy(loadSimulation);

/*
 * Navigation. Hick's Law + Miller's Law: five primary destinations and two secondary ones,
 * fewer than seven choices per group. Jakob's Law: a conventional top bar with the brand on the left.
 */
const PRIMARY: { route: Route; label: string }[] = [
  { route: { page: 'overview' }, label: 'Overview' },
  { route: { page: 'explorer' }, label: 'Correlations' },
  { route: { page: 'area' }, label: 'Area profiles' },
  { route: { page: 'priorities' }, label: 'Priorities' },
  { route: { page: 'simulation' }, label: 'Cyclone simulation' },
];
const SECONDARY: { route: Route; label: string }[] = [
  { route: { page: 'summary' }, label: 'Executive summary' },
  { route: { page: 'method' }, label: 'Method & limits' },
];

function Shell() {
  const route = useRoute();
  const { isMock } = useData();
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => { loadSimulation(); }, 1200);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => {
    const titles: Record<Route['page'], string> = { home: 'Welcome', overview: 'Overview', explorer: 'Correlations', area: 'Area profile', priorities: 'Priorities', simulation: 'Cyclone simulation', summary: 'Executive summary', method: 'Method & limits' };
    document.title = `${titles[route.page]} · Risk Overlap Explorer`;
  }, [route.page]);

  // The landing page is a full-screen map with its own minimal chrome (no dashboard header).
  if (route.page === 'home') {
    return (
      <>
        <Landing onDemo={() => setDemo(true)} />
        {demo && <DemoMode onExit={() => setDemo(false)} />}
      </>
    );
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="app-header no-print">
        <div className="app-header__inner">
          <a className="brand" href={href({ page: 'home' })} aria-label="Risk Overlap Explorer home">
            <span className="brand__mark" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 18 18"><circle cx="6" cy="9" r="4.5" fill="none" stroke="#fff" strokeWidth="1.6" /><circle cx="12" cy="9" r="4.5" fill="none" stroke="#7fd3c8" strokeWidth="1.6" /></svg>
            </span>
            <span>Risk Overlap Explorer<small>Budget · Poverty · Cyclone risk</small></span>
          </a>
          <nav className="nav" aria-label="Main">
            {PRIMARY.map((n) => <a key={n.label} href={href(n.route)} aria-current={route.page === n.route.page ? 'page' : undefined}>{n.label}</a>)}
            <span className="nav__sep" aria-hidden="true" />
            {SECONDARY.map((n) => <a key={n.label} href={href(n.route)} aria-current={route.page === n.route.page ? 'page' : undefined}>{n.label}</a>)}
          </nav>
          <button className="btn btn--primary" onClick={() => setDemo(true)} aria-haspopup="dialog">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9-5.5z" fill="currentColor" /></svg>
            Demo
          </button>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <Suspense fallback={<Loading label="Loading simulation…" height={520} />}>
          {route.page === 'overview' && <Overview />}
          {route.page === 'explorer' && <Explorer />}
          {route.page === 'area' && <AreaDetail id={route.id} />}
          {route.page === 'priorities' && <Priorities />}
          {route.page === 'simulation' && <Simulation />}
          {route.page === 'summary' && <Summary />}
          {route.page === 'method' && <Method />}
        </Suspense>
      </main>

      <footer className="footer no-print">
        Data: PSA Official Poverty Statistics 2018–2023 · BLGF LDRRMF 2018–2025 · BetterGov.PH DPWH contracts · Natural Earth coastline.
        Cyclone tracks and exposure are illustrative approximations. {isMock ? 'Running on bundled data (offline mode).' : 'Connected to live API.'} Exploratory decision-support indicators, not findings of wrongdoing.
      </footer>

      {demo && <DemoMode onExit={() => setDemo(false)} />}
    </>
  );
}

export default function App() {
  return <DataProvider><Shell /></DataProvider>;
}
