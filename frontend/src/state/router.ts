/**
 * Minimal hash router (no dependency). Hash routes work from file:// and any static host,
 * which matters for an offline presentation laptop.
 */
import { useEffect, useState } from 'react';

export type Route =
  | { page: 'home'; storm?: string }
  | { page: 'priorities' }
  | { page: 'area'; id?: string }
  | { page: 'funding' }
  | { page: 'summary' }
  | { page: 'method' };

export function parseHash(hash: string): Route {
  const [, page, id] = hash.replace(/^#/, '').split('/');
  const arg = id ? decodeURIComponent(id) : undefined;
  switch (page) {
    case 'priorities': case 'overview': return { page: 'priorities' }; // 'overview' = old link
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
  return `#/${r.page}${r.page === 'area' && r.id ? `/${encodeURIComponent(r.id)}` : ''}`;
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
