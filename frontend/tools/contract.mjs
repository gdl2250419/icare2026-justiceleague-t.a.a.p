#!/usr/bin/env node
/**
 * The data contract between the backend and this front end.
 *
 *   node tools/contract.mjs          # regenerate src/api/contract.gen.ts from the schemas
 *   node tools/contract.mjs --check  # also validate the backend's current files against them
 *
 * Schemas (JSON Schema 2020-12):
 * - outputs/typhoon_risk/v<model>/schemas/*.schema.json, written by the backend itself (risk/outputs.py)
 * - api/schemas/*.schema.json, for the files the backend writes without a schema (storms, regions,
 *   and the fields the UI reads from methodology and validation_report)
 *
 * The TypeScript types are generated, never written by hand, so the UI cannot drift from the backend.
 * --check uses a small validator for the keywords these schemas use (type, properties, required,
 * items, anyOf, enum, pattern, minimum, maximum, minItems, maxItems, additionalProperties).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'risk/config.json'), 'utf8'));
const MODEL = path.join(ROOT, 'outputs/typhoon_risk', `v${cfg.model_version}`);
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

/** schema name → [TypeScript name, endpoint, backend file] */
const ENDPOINTS = {
  regional_priority: ['RegionalPriorityResponse', '/api/priority', path.join(MODEL, 'regional_priority.json')],
  factor_results: ['FactorResultsResponse', '/api/factors', path.join(MODEL, 'factor_results.json')],
  indicator_results: ['IndicatorResultsResponse', '/api/indicators', path.join(MODEL, 'indicator_results.json')],
  funding_comparison: ['FundingComparisonResponse', '/api/funding', path.join(MODEL, 'funding_comparison.json')],
  methodology: ['MethodologyResponse', '/api/methodology', path.join(MODEL, 'methodology.json')],
  validation_report: ['ValidationReportResponse', '/api/validation', path.join(MODEL, 'validation_report.json')],
  regions: ['RegionsResponse', '/api/regions', path.join(ROOT, 'data/ui/regions.geojson')],
  storms_index: ['StormsIndexResponse', '/api/storms', path.join(ROOT, 'data/ui/storms_index.json')],
  storm: ['StormResponse', '/api/storms/{sid}', path.join(ROOT, 'data/ui/storms/2013306N07162.json')],
  simulation_index: ['SimulationIndexResponse', '/api/simulation', path.join(ROOT, 'data/ui/simulation/index.json')],
  simulation: ['SimulationResponse', '/api/simulation/{scenario}', path.join(ROOT, 'data/ui/simulation/amihan-moderate-sty.json')],
  simulation_analogs: ['SimulationAnalogsResponse', '/api/simulation/analogs', path.join(ROOT, 'data/ui/simulation/analogs.json')],
  decision: ['DecisionResponse', '/api/decision', path.join(ROOT, 'data/ui/decision/guide.json')],
  health: ['HealthResponse', '/api/health', null],
};
// the API's own schemas win for methodology and validation_report: the backend's say only `data: object`
const schemaFiles = {};
for (const dir of [path.join(MODEL, 'schemas'), path.join(ROOT, 'api/schemas')]) {
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.schema.json'))) schemaFiles[f.replace('.schema.json', '')] = path.join(dir, f);
}

/* ---------- JSON Schema → TypeScript ---------- */
const lit = (v) => JSON.stringify(v);
function ts(s, ind = '') {
  if (!s || Object.keys(s).length === 0) return 'unknown';
  if (s.anyOf) return s.anyOf.map((x) => ts(x, ind)).join(' | ');
  if (s.enum) return s.enum.map(lit).join(' | ');
  const t = s.type;
  if (Array.isArray(t)) return t.map((x) => ts({ ...s, type: x }, ind)).join(' | ');
  if (t === 'string') return 'string';
  if (t === 'number' || t === 'integer') return 'number';
  if (t === 'boolean') return 'boolean';
  if (t === 'null') return 'null';
  if (t === 'array') {
    const inner = ts(s.items, ind);
    return /[|&]/.test(inner) ? `(${inner})[]` : `${inner}[]`;
  }
  if (t === 'object') {
    if (!s.properties) return s.additionalProperties && s.additionalProperties !== true ? `Record<string, ${ts(s.additionalProperties, ind)}>` : 'Record<string, unknown>';
    const req = new Set(s.required ?? []);
    const next = ind + '  ';
    const rows = Object.entries(s.properties).map(([k, v]) => `${next}${/^[A-Za-z_$][\w$]*$/.test(k) ? k : lit(k)}${req.has(k) ? '' : '?'}: ${ts(v, next)};`);
    return `{\n${rows.join('\n')}\n${ind}}`;
  }
  return 'unknown';
}

/* ---------- small validator ---------- */
function validate(s, v, at, errs) {
  if (errs.length > 20 || !s || Object.keys(s).length === 0) return;
  if (s.anyOf) {
    if (!s.anyOf.some((x) => { const e = []; validate(x, v, at, e); return !e.length; })) errs.push(`${at}: matches none of anyOf`);
    return;
  }
  const t = s.type;
  const typeOk = t === undefined ? true
    : t === 'null' ? v === null
      : t === 'array' ? Array.isArray(v)
        : t === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v)
          : t === 'integer' ? Number.isInteger(v)
            : typeof v === t;
  if (!typeOk) { errs.push(`${at}: expected ${t}, got ${v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v}`); return; }
  if (s.enum && !s.enum.includes(v)) errs.push(`${at}: ${lit(v)} not in enum`);
  if (s.pattern && !new RegExp(s.pattern).test(v)) errs.push(`${at}: ${lit(v)} does not match ${s.pattern}`);
  if (s.minimum !== undefined && v < s.minimum) errs.push(`${at}: ${v} < ${s.minimum}`);
  if (s.maximum !== undefined && v > s.maximum) errs.push(`${at}: ${v} > ${s.maximum}`);
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < s.minItems) errs.push(`${at}: fewer than ${s.minItems} items`);
    if (s.maxItems !== undefined && v.length > s.maxItems) errs.push(`${at}: more than ${s.maxItems} items`);
    if (s.items) v.forEach((x, i) => validate(s.items, x, `${at}[${i}]`, errs));
  } else if (t === 'object') {
    for (const k of s.required ?? []) if (!(k in v)) errs.push(`${at}: missing ${k}`);
    for (const [k, x] of Object.entries(v)) {
      if (s.properties?.[k]) validate(s.properties[k], x, `${at}.${k}`, errs);
      else if (s.additionalProperties === false) errs.push(`${at}: unexpected ${k}`);
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') validate(s.additionalProperties, x, `${at}.${k}`, errs);
    }
  }
}

/* ---------- generate ---------- */
const lines = [
  '/**',
  ' * GENERATED by tools/contract.mjs from the backend JSON Schemas. Do not edit by hand.',
  ` * Model ${cfg.model_version}: outputs/typhoon_risk/v${cfg.model_version}/schemas + api/schemas`,
  ' */',
  '',
];
for (const [name, [tsName, endpoint]] of Object.entries(ENDPOINTS)) {
  const s = read(schemaFiles[name]);
  lines.push(`/** ${endpoint}${s.description ? `: ${s.description.replace(/\*\//g, '')}` : ''} */`);
  lines.push(`export type ${tsName} = ${ts(s)};`, '');
}
lines.push('/** Row types, for convenience. */');
lines.push("export type RegionalPriority = RegionalPriorityResponse['data'][number];");
lines.push("export type FactorResult = FactorResultsResponse['data'][number];");
lines.push("export type IndicatorResult = IndicatorResultsResponse['data'][number];");
lines.push("export type FundingRow = FundingComparisonResponse['data'][number];");
lines.push("export type StormSummary = StormsIndexResponse['storms'][number];");
lines.push("export type StormCategory = StormsIndexResponse['categories'][number];");
lines.push("export type RegionFeature = RegionsResponse['features'][number];");
lines.push("export type PriorityClass = RegionalPriority['priority_classification'];");
lines.push("export type SimulationAnalog = SimulationResponse['analogs'][number];");
lines.push("export type SimulationRegion = SimulationResponse['regions'][number];");
lines.push("export type SimulationStorm = SimulationResponse['storm'];");
lines.push("export type DecisionRegion = DecisionResponse['regions'][number];");
lines.push("export type DecisionAction = DecisionRegion['actions'][number];");
lines.push("export type StormStage = DecisionResponse['storm_stages'][number];");
lines.push('');
const outFile = path.join(ROOT, 'frontend/src/api/contract.gen.ts');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, lines.join('\n'));
console.log(`wrote ${path.relative(ROOT, outFile)} (${Object.keys(ENDPOINTS).length} responses, model ${cfg.model_version})`);

if (process.argv.includes('--check')) {
  let bad = 0;
  for (const [name, [, endpoint, file]] of Object.entries(ENDPOINTS)) {
    if (!file) continue;
    const errs = [];
    if (!fs.existsSync(file)) errs.push('file missing (backend not built)');
    else validate(read(schemaFiles[name]), read(file), '$', errs);
    // every storm file, not just the sample
    if ((name === 'storm' || name === 'simulation') && !errs.length) {
      const dir = path.dirname(file);
      for (const f of fs.readdirSync(dir).filter((x) => x !== 'index.json' && x !== 'analogs.json')) { validate(read(schemaFiles[name]), read(path.join(dir, f)), f, errs); if (errs.length) break; }
    }
    console.log(`${errs.length ? 'FAIL' : 'ok  '} ${endpoint.padEnd(18)} ${path.relative(ROOT, file)}${errs.length ? '\n     ' + errs.slice(0, 5).join('\n     ') : ''}`);
    bad += errs.length ? 1 : 0;
  }
  process.exit(bad ? 1 : 0);
}
