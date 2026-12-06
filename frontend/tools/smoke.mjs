#!/usr/bin/env node
/**
 * Smoke test: the front end renders from a REAL backend response.
 *
 *   node tools/smoke.mjs                       # starts python -m api.server itself
 *   ICARE_API_URL=http://127.0.0.1:8000 node tools/smoke.mjs   # or uses one already running
 *
 * 1. Fetches every endpoint from the running backend API.
 * 2. Renders the dashboard pages on the server with those responses (Vite SSR, the app's own code).
 * 3. Checks that what the pages show is what the backend sent: every region's name, the backend's
 *    score to one decimal, its class, the model version, a funding value and the limitations.
 * 4. Changes the response (two regions swap scores and classes) and checks the page follows.
 * Exit code 0 = pass.
 */
import { spawn } from 'child_process';
import fs from 'fs';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer } from 'vite';

const FRONT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(FRONT, '..');
let api = process.env.ICARE_API_URL;
let child = null;
const fail = (msg) => { console.error(`FAIL ${msg}`); child?.kill(); process.exit(1); };
const ok = (msg) => console.log(`ok   ${msg}`);

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
if (!api) {
  const venv = path.join(ROOT, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const python = process.env.ICARE_PYTHON || (fs.existsSync(venv) ? venv : 'python');
  const port = await freePort();
  child = spawn(python, ['-m', 'api.server', '--port', String(port)], { cwd: ROOT, stdio: 'ignore' });
  child.on('error', (e) => fail(`could not start the backend API with ${python}: ${e.message}`));
  api = `http://127.0.0.1:${port}`;
}
const get = async (p) => { const r = await fetch(api + p); if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`); return r.json(); };
for (let i = 0; ; i++) {
  try { await get('/api/health'); break; } catch (e) { if (i > 50) fail(`backend API not answering at ${api}: ${e.message}`); await new Promise((r) => setTimeout(r, 200)); }
}
ok(`backend API at ${api}`);

const paths = ['/api/priority', '/api/factors', '/api/indicators', '/api/funding', '/api/methodology', '/api/validation', '/api/regions', '/api/storms', '/api/health'];
const responses = Object.fromEntries(await Promise.all(paths.map(async (p) => [p, await get(p)])));
ok(`fetched ${paths.length} endpoints (model ${responses['/api/priority'].model_version}, ${responses['/api/priority'].data.length} regions, ${responses['/api/storms'].storms.length} storms)`);

const vite = await createServer({ root: FRONT, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
try {
  const { render } = await vite.ssrLoadModule('/tools/smoke-render.tsx');
  const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
  const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

  // 1. pages render the backend's values
  let out = render(responses);
  const pri = text(out.priorities);
  const rows = responses['/api/priority'].data;
  check(rows.every((r) => pri.includes(r.region_short)), 'Priorities shows every region the backend returned');
  check(rows.every((r) => r.priority_score == null || pri.includes(r.priority_score.toFixed(1))), "Priorities shows each backend score (one decimal)");
  check(pri.includes(`Model ${responses['/api/priority'].model_version}`), 'Priorities shows the backend model version');
  const high = rows.filter((r) => r.priority_classification === 'High Priority').map((r) => r.region_short);
  check(high.every((h) => pri.includes(h)) && pri.includes(`${high.length} of ${rows.length} regions are classed High Priority`), `Takeaway lists the backend's ${high.length} High Priority regions`);
  const fund = text(out.funding);
  const lastFy = Math.max(...responses['/api/funding'].data.map((f) => f.fiscal_year));
  const f0 = responses['/api/funding'].data.find((f) => f.fiscal_year === lastFy && f.funding_per_family_php != null);
  check(fund.includes(`FY ${lastFy}`) && fund.includes(`₱${f0.funding_per_family_php.toLocaleString('en-PH', { maximumFractionDigits: 0 })}`), `Funding shows FY ${lastFy} funds per family from the backend`);
  const first = rows.find((r) => r.priority_rank === 1);
  const reg = text(out.region(first.region_psgc));
  const inds = responses['/api/indicators'].data.filter((i) => i.region_psgc === first.region_psgc);
  check(reg.includes(first.region_name) && inds.every((i) => reg.includes(i.indicator_name)), `Region profile of #1 (${first.region_short}) shows all ${inds.length} backend indicators`);
  const meth = text(out.method);
  check(responses['/api/validation'].data.limitations.every((l) => meth.includes(l.replace(/\s+/g, ' '))), 'Method shows every backend limitation');
  check(meth.includes(responses['/api/methodology'].data.formula), 'Method shows the backend formula');
  const sum = text(out.summary);
  check(rows.every((r) => sum.includes(r.region_short)), 'Executive summary lists every region');

  // 2. a different backend answer changes the page
  const a = rows.find((r) => r.priority_rank === 1), b = rows.find((r) => r.priority_rank === rows.filter((x) => x.priority_rank != null).length);
  const swapped = structuredClone(responses);
  for (const r of swapped['/api/priority'].data) {
    if (r.region_psgc === a.region_psgc) Object.assign(r, { priority_score: b.priority_score, priority_rank: b.priority_rank, priority_classification: b.priority_classification });
    else if (r.region_psgc === b.region_psgc) Object.assign(r, { priority_score: a.priority_score, priority_rank: a.priority_rank, priority_classification: a.priority_classification });
  }
  out = render(swapped);
  const order = (html) => [...html.matchAll(/<strong>([^<]+)<\/strong><\/a><br\/?>/g)].map((m) => m[1]);
  const before = order(render(responses).priorities), after = order(out.priorities);
  check(before[0] === a.region_short && after[0] === b.region_short && after.at(-1 - rows.filter((r) => r.priority_rank == null).length) === a.region_short,
    `Changed backend output reorders the page (${before[0]} first → ${after[0]} first)`);
} finally {
  await vite.close();
  child?.kill();
}
console.log('smoke test passed');
