import { useEffect } from 'react';
import { href, useRoute, type Route } from './state/router';
import { useResource } from './api/client';
import { fmtDate } from './api/model';
import Landing from './pages/Landing';
import Priorities from './pages/Priorities';
import Region from './pages/Region';
import Funding from './pages/Funding';
import Summary from './pages/Summary';
import Method from './pages/Method';

/*
 * Navigation. Hick's Law + Miller's Law: three primary destinations and two secondary ones.
 * The order follows the backend's outputs by importance: the priority ranking (its main result),
 * the region detail behind it, then funding (context the backend keeps out of the score).
 * Jakob's Law: a conventional top bar with the brand on the left.
 */
const PRIMARY: { route: Route; label: string }[] = [
  { route: { page: 'priorities' }, label: 'Priorities' },
  { route: { page: 'area' }, label: 'Region profiles' },
  { route: { page: 'funding' }, label: 'Disaster funds' },
];
const SECONDARY: { route: Route; label: string }[] = [
  { route: { page: 'summary' }, label: 'Executive summary' },
  { route: { page: 'method' }, label: 'Method & limits' },
];
const TITLES: Record<Route['page'], string> = { home: 'Map', priorities: 'Priorities', area: 'Region profile', funding: 'Disaster funds', summary: 'Executive summary', method: 'Method & limits' };

export default function App() {
  const route = useRoute();
  useEffect(() => { document.title = `${TITLES[route.page]} · Typhoon Priority Explorer`; }, [route.page]);

  // The landing page is a full-screen map with its own minimal chrome (no dashboard header).
  if (route.page === 'home') return <Landing storm={route.storm} />;

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="app-header no-print">
        <div className="app-header__inner">
          <a className="brand" href={href({ page: 'home' })} aria-label="Typhoon Priority Explorer home (map)">
            <span className="brand__mark" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 18 18"><circle cx="6" cy="9" r="4.5" fill="none" stroke="#fff" strokeWidth="1.6" /><circle cx="12" cy="9" r="4.5" fill="none" stroke="#7fd3c8" strokeWidth="1.6" /></svg>
            </span>
            <span>Typhoon Priority Explorer<small>18 regions · hazard, exposure, vulnerability, damage</small></span>
          </a>
          <nav className="nav" aria-label="Main">
            {PRIMARY.map((n) => <a key={n.label} href={href(n.route)} aria-current={route.page === n.route.page ? 'page' : undefined}>{n.label}</a>)}
            <span className="nav__sep" aria-hidden="true" />
            {SECONDARY.map((n) => <a key={n.label} href={href(n.route)} aria-current={route.page === n.route.page ? 'page' : undefined}>{n.label}</a>)}
          </nav>
          <a className="btn btn--primary" href={href({ page: 'home' })}>Map</a>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        {route.page === 'priorities' && <Priorities />}
        {route.page === 'area' && <Region id={route.id} />}
        {route.page === 'funding' && <Funding />}
        {route.page === 'summary' && <Summary />}
        {route.page === 'method' && <Method />}
      </main>

      <BackendFooter />
    </>
  );
}

/** Where the numbers come from, and whether the backend is answering right now. */
function BackendFooter() {
  const h = useResource('/api/health');
  return (
    <footer className="footer no-print">
      {h.status === 'ready' && h.data
        ? <>Data: backend model {h.data.model_version}, computed {fmtDate(h.data.calculation_timestamp)}{h.data.status !== 'ok' && <> · <strong>some backend files are missing</strong> ({Object.entries(h.data.files).filter(([, ok]) => !ok).map(([k]) => k).join(', ')})</>}{h.stale && <> · <strong>backend not answering, showing last data</strong></>}.</>
        : h.status === 'error' ? <><strong>Backend API not reachable.</strong> Start it with <code>python -m api.server</code>.</> : 'Connecting to the backend…'}
      {' '}Sources: NOAA IBTrACS v04r01, OCHA COD-AB (PSA/NAMRIA), PSA, BLGF LDRRMF, 510 / Red Cross, DROMIC, UP NOAH (see Method). Exploratory decision support; scores compare regions and are not probabilities.
    </footer>
  );
}
