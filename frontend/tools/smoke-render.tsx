/**
 * Server-side render of the dashboard pages from real API responses (loaded by tools/smoke.mjs
 * through Vite's SSR module loader, so it uses the app's own code and imports unchanged).
 */
import { renderToString } from 'react-dom/server';
import { prime } from '../src/api/client';
import Priorities from '../src/pages/Priorities';
import Funding from '../src/pages/Funding';
import Region from '../src/pages/Region';
import Method from '../src/pages/Method';
import Summary from '../src/pages/Summary';

export function render(responses: Record<string, unknown>) {
  for (const [path, data] of Object.entries(responses)) prime(path, data);
  return {
    priorities: renderToString(<Priorities />),
    funding: renderToString(<Funding />),
    region: (psgc: string) => renderToString(<Region id={psgc} />),
    method: renderToString(<Method />),
    summary: renderToString(<Summary />),
  };
}
