#!/usr/bin/env node
/**
 * Starts the backend API and the front end together:  npm run dev  (from the repo root)
 *
 *   backend   python -m api.server        http://127.0.0.1:8000/api
 *   frontend  vite (proxies /api there)   http://localhost:5173
 *
 * Python: $ICARE_PYTHON if set, else .venv's python if the repo has one, else `python`.
 * Ctrl+C stops both. If either stops, the other is stopped too.
 */
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const venv = path.join(ROOT, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const python = process.env.ICARE_PYTHON || (fs.existsSync(venv) ? venv : 'python');
const port = process.env.ICARE_API_PORT || '8000';

const procs = [];
const run = (name, cmd, args, cwd) => {
  const p = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' && cmd === 'npm', env: { ...process.env, ICARE_API_PORT: port } });
  const tag = (line) => `[${name}] ${line}`;
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => console.log(tag(l))));
  p.on('error', (e) => { console.error(tag(`could not start ${cmd}: ${e.message}`)); stop(1); });
  p.on('exit', (code) => { console.log(tag(`stopped (${code ?? 'signal'})`)); stop(code ?? 0); });
  procs.push(p);
};
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const p of procs) if (p.exitCode == null) p.kill();
  setTimeout(() => process.exit(code), 300);
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

// Preflight: on Windows, `python` may be the Microsoft Store stub, which prints "Python was not found"
// and exits. Say so plainly instead of starting a front end that can only show "backend unavailable".
const probe = spawnSync(python, ['-c', 'import sys; print(sys.version_info[:2] >= (3, 12))'], { encoding: 'utf8' });
if (probe.error || probe.status !== 0 || !probe.stdout.includes('True')) {
  console.error([
    `[api] No usable Python 3.12+ found (tried: ${python}).`,
    '      Install Python 3.12 or newer (python.org, or: winget install Python.Python.3.12), then from the repo root:',
    '        python -m venv .venv',
    '        .venv\\Scripts\\python -m pip install -r requirements.txt',
    '      Or point ICARE_PYTHON at an existing python.exe. Then run npm run dev again.',
  ].join('\n'));
  process.exit(1);
}

run('api', python, ['-m', 'api.server', '--port', port], ROOT);
run('web', 'npm', ['run', 'dev'], path.join(ROOT, 'frontend'));
