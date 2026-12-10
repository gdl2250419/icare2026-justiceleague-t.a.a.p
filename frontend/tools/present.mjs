#!/usr/bin/env node
/**
 * Live demo with a public link:  npm run present  (from the repo root)
 *
 *   1. builds the front end (skip with --no-build)
 *   2. backend   python -m api.server            http://127.0.0.1:8000/api
 *   3. frontend  vite preview (proxies /api)      http://localhost:4173
 *   4. tunnel    cloudflared quick tunnel         https://<random>.trycloudflare.com  (printed below)
 *
 * The public link changes every run and works only while this window stays open and the laptop is online.
 * Needs cloudflared: winget install Cloudflare.cloudflared. Ctrl+C stops everything.
 */
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FRONT = path.join(ROOT, 'frontend');
const win = process.platform === 'win32';
const venv = path.join(ROOT, '.venv', win ? 'Scripts/python.exe' : 'bin/python');
const python = process.env.ICARE_PYTHON || (fs.existsSync(venv) ? venv : 'python');
const port = process.env.ICARE_API_PORT || '8000';

// cloudflared: on PATH, or where winget installs it (a terminal opened before the install has an old PATH)
const cfCandidates = ['cloudflared', 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe', 'C:\\Program Files\\cloudflared\\cloudflared.exe'];
const cloudflared = cfCandidates.find((c) => !spawnSync(c, ['--version']).error);
if (!cloudflared) {
  console.error('cloudflared not found. Install it with:  winget install Cloudflare.cloudflared   then run npm run present again.');
  process.exit(1);
}

if (!process.argv.includes('--no-build')) {
  console.log('[build] building the front end...');
  const b = spawnSync('npm', ['run', 'build'], { cwd: FRONT, stdio: 'inherit', shell: win });
  if (b.status !== 0) process.exit(b.status ?? 1);
}

const procs = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const p of procs) if (p.exitCode == null) p.kill();
  setTimeout(() => process.exit(code), 300);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

const banner = (url) => console.log([
  '',
  '  ============================================================',
  '   PUBLIC LINK (share this):',
  `     ${url}`,
  '   On this laptop:  http://localhost:4173',
  '   Keep this window open. Ctrl+C stops the demo.',
  '  ============================================================',
  '',
].join('\n'));

const run = (name, cmd, args, cwd, quiet = false) => {
  const p = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], shell: win && cmd === 'npm', env: { ...process.env, ICARE_API_PORT: port } });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => {
    const url = l.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (url) return banner(url[0]);
    if (!quiet) console.log(`[${name}] ${l}`);
  }));
  p.on('error', (e) => { console.error(`[${name}] could not start ${cmd}: ${e.message}`); stop(1); });
  p.on('exit', (code) => { console.log(`[${name}] stopped (${code ?? 'signal'})`); stop(code ?? 0); });
  procs.push(p);
};

run('api', python, ['-m', 'api.server', '--port', port], ROOT);
run('web', 'npm', ['run', 'preview'], FRONT);
run('tunnel', cloudflared, ['tunnel', '--no-autoupdate', '--url', 'http://localhost:4173'], ROOT, true);
console.log('[tunnel] opening a public link (takes ~5-10 s)...');
