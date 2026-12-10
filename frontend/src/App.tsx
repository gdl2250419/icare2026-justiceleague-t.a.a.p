import { useEffect, useState } from 'react';
import { href, useRoute, type Route } from './state/router';
import { useResource } from './api/client';
import { fmtDate } from './api/model';
import Landing from './pages/Landing';
import Priorities from './pages/Priorities';
import Plan from './pages/Plan';
import Region from './pages/Region';
import Funding from './pages/Funding';
import Summary from './pages/Summary';
import Method from './pages/Method';
import { BRAND } from './brand';
import { StormContext } from './components/StormContext';

/*
 * Navigation. Hick's Law + Miller's Law: four primary destinations and two secondary ones.
 * The action plan comes first because it is the decision the tool supports (what to do, where, who
 * leads); then the priority ranking behind it, the region detail, and funding.
 * Jakob's Law: a conventional top bar with the brand on the left.
 */
const PRIMARY: { route: Route; label: string }[] = [
  { route: { page: 'plan' }, label: 'Action plan' },
  { route: { page: 'priorities' }, label: 'Priorities' },
  { route: { page: 'area' }, label: 'Region profiles' },
  { route: { page: 'funding' }, label: 'Disaster funds' },
];
const SECONDARY: { route: Route; label: string }[] = [
  { route: { page: 'summary' }, label: 'Executive summary' },
  { route: { page: 'method' }, label: 'Method & limits' },
];
const TITLES: Record<Route['page'], string> = { home: 'Map', plan: 'Action plan', priorities: 'Priorities', area: 'Region profile', funding: 'Disaster funds', summary: 'Executive summary', method: 'Method & limits' };

export default function App() {
  const route = useRoute();
  useEffect(() => { document.title = `${TITLES[route.page]} · ${BRAND.short}`; }, [route.page]);
  // phones: the tabs fold into a menu (the button is hidden on larger screens); it closes when a page is picked
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    const onNav = () => setMenu(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('hashchange', onNav);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', onNav); };
  }, [menu]);

  // The landing page is a full-screen map with its own minimal chrome (no dashboard header).
  if (route.page === 'home') return <Landing storm={route.storm} />;

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="app-header no-print">
        <div className="app-header__inner">
          <a className="brand" href={href({ page: 'home' })} aria-label={`${BRAND.short} home (map)`}>
            <span className="brand__mark" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}brand/taaap-mark.png`} alt="" width="22" height="22" /></span>
            <span>{BRAND.short}<small>{BRAND.name}</small></span>
          </a>
          <button type="button" className="nav-toggle" aria-expanded={menu} aria-controls="main-nav" onClick={() => setMenu((o) => !o)}>
            <span>{TITLES[route.page]}</span>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 5l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            <span className="sr-only">: open the page menu</span>
          </button>
          <nav id="main-nav" className={`nav${menu ? ' is-open' : ''}`} aria-label="Main" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setMenu(false); }}>
            {PRIMARY.map((n) => <a key={n.label} href={href(n.route)} aria-current={route.page === n.route.page ? 'page' : undefined}>{n.label}</a>)}
            <span className="nav__sep" aria-hidden="true" />
            {SECONDARY.map((n) => <a key={n.label} href={href(n.route)} aria-current={route.page === n.route.page ? 'page' : undefined}>{n.label}</a>)}
          </nav>
          <a className="btn btn--primary" href={href({ page: 'home' })}>Map</a>
        </div>
      </header>

      {/* every page but Disaster funds and Method follows one simulated storm */}
      {['plan', 'priorities', 'area', 'summary'].includes(route.page) && <StormContext />}

      <main id="main" tabIndex={-1}>
        {route.page === 'plan' && <Plan agency={route.agency} focus={route.focus} storm={route.storm} />}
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
