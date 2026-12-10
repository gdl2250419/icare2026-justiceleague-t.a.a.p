/**
 * Minimal hash router (no dependency). Hash routes work from file:// and any static host,
 * which matters for an offline presentation laptop.
 */
import { useEffect, useState } from 'react';

export type Route =
  | { page: 'home'; storm?: string }
  | { page: 'priorities' }
  | { page: 'plan'; agency?: string; focus?: string; storm?: string }
  | { page: 'area'; id?: string }
  | { page: 'funding' }
  | { page: 'summary' }
  | { page: 'method' };

export function parseHash(hash: string): Route {
  const [, page, id, id2, id3] = hash.replace(/^#/, '').split('/');
  const arg = id ? decodeURIComponent(id) : undefined;
  switch (page) {
    case 'priorities': case 'overview': return { page: 'priorities' }; // 'overview' = old link
    // #/plan/<agency id> filters by lead agency; #/plan/<10-digit region code> opens that region
    // #/plan/storm/<storm id>[/<agency id>] ranks the regions by that storm's impact on them
    case 'plan': case 'actions':
      if (arg === 'storm' && id2) return { page: 'plan', storm: decodeURIComponent(id2), agency: id3 ? decodeURIComponent(id3) : undefined };
      return arg && /^[0-9]{10}$/.test(arg) ? { page: 'plan', focus: arg } : { page: 'plan', agency: arg };
    case 'area': return { page: 'area', id: arg };
    case 'funding': return { page: 'funding' };
    case 'summary': return { page: 'summary' };
    case 'method': case 'explorer': return { page: 'method' }; // the correlations now live on the Method page
    case 'storm': return { page: 'home', storm: arg }; // #/storm/<sid> opens the map in cyclone mode
    case 'simulation': return { page: 'home', storm: '' };
    default: return { page: 'home' }; // '#/' and anything unknown open the landing page
  }
}

export const href = (r: Route) => {
  if (r.page === 'home') return r.storm != null ? `#/storm/${encodeURIComponent(r.storm)}` : '#/';
  if (r.page === 'plan' && r.storm) return `#/plan/storm/${encodeURIComponent(r.storm)}${r.agency ? `/${encodeURIComponent(r.agency)}` : ''}`;
  return `#/${r.page}${r.page === 'area' && r.id ? `/${encodeURIComponent(r.id)}` : r.page === 'plan' && (r.focus || r.agency) ? `/${encodeURIComponent((r.focus || r.agency)!)}` : ''}`;
};
export const navigate = (r: Route) => { window.location.hash = href(r); };

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => { setRoute(parseHash(window.location.hash)); window.scrollTo({ top: 0 }); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
