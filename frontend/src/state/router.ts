/**
 * Minimal hash router (no dependency). Hash routes work from file:// and any static host,
 * which matters for an offline presentation laptop.
 */
import { useEffect, useState } from 'react';

export type Route =
  | { page: 'home' }
  | { page: 'overview' }
  | { page: 'explorer' }
  | { page: 'area'; id?: string }
  | { page: 'priorities' }
  | { page: 'simulation' }
  | { page: 'summary' }
  | { page: 'method' };

export function parseHash(hash: string): Route {
  const [, page, id] = hash.replace(/^#/, '').split('/');
  switch (page) {
    case 'overview': return { page: 'overview' };
    case 'explorer': return { page: 'explorer' };
    case 'area': return { page: 'area', id: id ? decodeURIComponent(id) : undefined };
    case 'priorities': return { page: 'priorities' };
    case 'simulation': return { page: 'simulation' };
    case 'summary': return { page: 'summary' };
    case 'method': return { page: 'method' };
    default: return { page: 'home' }; // '#/' and anything unknown open the landing page
  }
}

export const href = (r: Route) => r.page === 'home' ? '#/' : `#/${r.page}${r.page === 'area' && r.id ? `/${encodeURIComponent(r.id)}` : ''}`;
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
