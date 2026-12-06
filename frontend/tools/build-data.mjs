#!/usr/bin/env node
/**
 * build-data.mjs — derives the front end's mock data from the ICARE 2026 datasets.
 *
 * Run from /frontend:   node tools/build-data.mjs
 * Output:               src/data/generated/provinces.json
 *
 * Every number in the output is computed from repo datasets; nothing is typed in by hand.
 * (The cyclone analog tracks are the one exception. They live in src/data/cyclones.ts,
 *  are marked as external/illustrative, and are NOT used here.)
 *
 * Sources used:
 *  - PSA poverty incidence (population)         data/PSA/Poverty/Poverty_Thresholds_Incidence
 *  - PSA poverty magnitudes (poor population)   data/PSA/Poverty/Poverty_Magnitudes
 *  - BLGF LDRRMF appropriations/expenditures    data/LGF/LDRRMF
 *  - BetterGov DPWH contracts (flood + coords)  data/BetterGov/DPWH_Projects
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..', '..');
const DATA = path.join(ROOT, 'data');
const OUT = path.resolve(here, '..', 'src', 'data', 'generated');

/* ---------- tiny, quote-aware CSV reader (handles quoted commas and newlines) ---------- */
function* parseCsv(text) {
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field.replace(/\r$/, '')); yield row; row = []; field = ''; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); yield row; }
}
function readCsv(rel) {
  const text = fs.readFileSync(path.join(DATA, rel), 'utf8').replace(/^﻿/, '');
  const it = parseCsv(text);
  const header = it.next().value.map((h) => h.trim());
  const rows = [];
  for (const r of it) {
    if (r.length < 2) continue;
    const o = {};
    header.forEach((h, i) => { o[h] = r[i]; });
    rows.push(o);
  }
  return rows;
}
const num = (v) => (v === undefined || v === '' || v === 'NA' || v === '<NA>' ? null : Number(v));

/* ---------- province name normalisation (shared key across datasets) ---------- */
const ALIASES = {
  // dataset spelling -> canonical key
  'cotabato north cotabato': 'cotabato', 'north cotabato': 'cotabato',
  'compostela valley': 'davao de oro', 'davao de oro compostela valley': 'davao de oro',
  'samar western samar': 'samar', 'western samar': 'samar',
  'mt province': 'mountain province',
  'cotabato city': 'cotabato city',
  'maguindanao del norte': 'maguindanao', 'maguindanao del sur': 'maguindanao',
  'davao occidental': 'davao occidental',
  'city of isabela': 'isabela city',
  // DPWH district-office spellings
  'lower kalinga': 'kalinga', 'upper kalinga': 'kalinga',
  'mindoro occidental': 'occidental mindoro', 'mindoro oriental': 'oriental mindoro',
};
function key(name) {
  let s = String(name || '').toLowerCase().replace(/\(.*?\)/g, (m) => ' ' + m.slice(1, -1) + ' ');
  s = s.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (ALIASES[s]) return ALIASES[s];
  // strip parentheticals as a second attempt
  const s2 = String(name || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return ALIASES[s2] || s2;
}

/** A few HUCs are tagged geo_level=Province in the PSA file ("City of Lapu-Lapu (Opon)", "Isabela City"). */
const isCityRow = (n) => { const s = String(n).replace(/\([^)]*\)/g, '').trim(); return /^city of /i.test(s) || / city$/i.test(s); };

/* ---------- 1. Poverty incidence (PSA) ---------- */
const pov = readCsv('PSA/Poverty/Poverty_Thresholds_Incidence/subnational_poverty_incidence_2018_2023.csv')
  .filter((r) => r.geo_level === 'Province' && !isCityRow(r.geo_name)); // drop HUC rows mis-tagged as Province
const mag = readCsv('PSA/Poverty/Poverty_Magnitudes/subnational_poverty_magnitudes_2018_2023.csv')
  .filter((r) => r.geo_level === 'Province');

const provinces = new Map();
for (const r of pov) {
  const k = key(r.geo_name);
  if (!provinces.has(k)) provinces.set(k, { id: k.replace(/ /g, '-'), name: r.geo_name.trim(), region: r.region, poverty: {}, ldrrmf: {} });
  // Some provinces appear twice ("Palawan" and "Palawan (w/o the City of Puerto Princesa)") and one
  // of the pair can be blank. Never let a blank row overwrite a populated one.
  if (num(r.pop_pov_pct) == null && provinces.get(k).poverty[r.fiscal_year]) continue;
  provinces.get(k).poverty[r.fiscal_year] = {
    pct: num(r.pop_pov_pct), ciLow: num(r.pop_pov_ci_low), ciHigh: num(r.pop_pov_ci_high), cv: num(r.pop_pov_cv_pct),
  };
}
for (const r of mag) {
  const p = provinces.get(key(r.geo_name));
  if (!p || !p.poverty[r.fiscal_year]) continue;
  const poorK = num(r.poor_pop_k);
  p.poverty[r.fiscal_year].poorPopK = poorK;
  const pct = p.poverty[r.fiscal_year].pct;
  // Derived: total population ≈ poor population / incidence. Approximate; flagged in UI.
  if (poorK && pct) p.poverty[r.fiscal_year].popEstK = Math.round((poorK / (pct / 100)) * 10) / 10;
}

/* HUCs: PSA reports Highly Urbanized Cities separately from their geographic province, so
   their LDRRMF must be excluded too, or the province's budget-per-person is inflated. */
const cityKey = (n) => String(n || '').toLowerCase().replace(/\([^)]*\)/g, '').replace(/city of|city/g, '').replace(/[^a-z]/g, '');
const HUCS = new Set(readCsv('PSA/Poverty/Poverty_Thresholds_Incidence/subnational_poverty_incidence_2018_2023.csv')
  .filter((r) => r.geo_level === 'HUC' || (r.geo_level === 'Province' && isCityRow(r.geo_name))).map((r) => cityKey(r.geo_name)));
const excludedHuc = new Set();

/* ---------- 2. LDRRMF (BLGF) — sum every LGU (province + cities + municipalities) ---------- */
const ldr = readCsv('LGF/LDRRMF/lgu_ldrrmf_2018_2025.csv');
const unmatchedLdr = new Set();
for (const r of ldr) {
  const p = provinces.get(key(r.PROVINCE));
  if (!p) { unmatchedLdr.add(r.PROVINCE); continue; }
  const t = (r['LGU TYPE'] || r['LGU CODE'] || '').toLowerCase();
  if (t.includes('city') && HUCS.has(cityKey(r['LGU NAME']))) { excludedHuc.add(r['LGU NAME']); continue; }
  const y = r.fiscal_year;
  const a = num(r['TOTAL | Budget Appropriation']) ?? 0;
  const e = num(r['TOTAL | Expenditures']) ?? 0;
  const q = num(r['30% QUICK RESPONSE FUND | Expenditures']) ?? 0;
  const o = (p.ldrrmf[y] ||= { app: 0, exp: 0, qrfExp: 0, lgus: 0 });
  o.app += a; o.exp += e; o.qrfExp += q; o.lgus += 1;
}

/* ---------- 3. DPWH contracts: province centroids + flood-control investment ---------- */
console.log('Reading DPWH contracts (large file)…');
const dpwhText = fs.readFileSync(path.join(DATA, 'BetterGov/DPWH_Projects/dpwh_contracts_2016_2026.csv'), 'utf8');
const it = parseCsv(dpwhText);
const H = it.next().value;
const ix = Object.fromEntries(H.map((h, i) => [h.trim(), i]));
const coords = new Map(); // key -> {lats:[], lons:[]}
const flood = new Map();  // key -> php
let dpwhRows = 0;
for (const r of it) {
  if (r.length < H.length - 2) continue;
  dpwhRows++;
  const k = key(r[ix.province_norm]);
  if (!provinces.has(k)) continue;
  if (r[ix.has_valid_coords] === '1') {
    const c = coords.get(k) || { lats: [], lons: [] };
    if (c.lats.length < 4000) { c.lats.push(+r[ix.latitude]); c.lons.push(+r[ix.longitude]); }
    coords.set(k, c);
  }
  const sector = (r[ix.infra_sector] || '') + ' ' + (r[ix.category_raw] || '');
  if (/flood/i.test(sector)) flood.set(k, (flood.get(k) || 0) + (num(r[ix.budget_php]) || 0));
}
// BARMM provinces have no DPWH contracts (BARMM runs its own public works ministry), so no
// geotagged points exist. Fallback = approximate capital-town location, flagged coordsSource:'fallback'.
const FALLBACK = { basilan: [6.65, 122.13], 'lanao del sur': [8.0, 124.29], maguindanao: [6.95, 124.42], sulu: [6.05, 121.0], 'tawi tawi': [5.03, 119.77] };
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/* ---------- 4. Assemble flat, front-end-friendly records ---------- */
const out = [];
const missing = { coords: [], ldrrmf: [] };
for (const [k, p] of provinces) {
  const c = coords.get(k);
  const fb = FALLBACK[k];
  if (!c && !fb) missing.coords.push(p.name);
  const pv = p.poverty['2023'] || p.poverty['2021'];
  const pop = pv?.popEstK ?? p.poverty['2021']?.popEstK ?? null;
  const l23 = p.ldrrmf['2023'];
  if (!l23) missing.ldrrmf.push(p.name);
  const series = Object.entries(p.ldrrmf).sort().map(([y, v]) => ({
    year: +y, appPhp: Math.round(v.app), expPhp: Math.round(v.exp), qrfExpPhp: Math.round(v.qrfExp), lgus: v.lgus,
  }));
  out.push({
    id: p.id,
    name: p.name,
    region: p.region,
    lat: c ? +median(c.lats).toFixed(3) : fb ? fb[0] : null,
    lon: c ? +median(c.lons).toFixed(3) : fb ? fb[1] : null,
    coordsSource: c ? 'dpwh-median' : fb ? 'fallback' : 'none',
    popEstK: pop,
    poverty: Object.entries(p.poverty).sort().map(([y, v]) => ({ year: +y, ...v })),
    ldrrmf: series,
    // Headline budget indicator: 2023 LDRRMF appropriation per person (PHP), aligned to 2023 FIES poverty year.
    ldrrmfPerCapita2023: l23 && pop ? Math.round(l23.app / (pop * 1000)) : null,
    ldrrmfUtil2023: l23 && l23.app > 0 ? +(l23.exp / l23.app).toFixed(3) : null,
    floodCtrlPhp2016_2026: Math.round(flood.get(k) || 0),
    floodCtrlPerCapita: pop ? Math.round((flood.get(k) || 0) / (pop * 1000)) : null,
  });
}
out.sort((a, b) => a.name.localeCompare(b.name));

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'provinces.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  sources: [
    'PSA Official Poverty Statistics 2018/2021/2023 (population poverty incidence, 90% CI, CV)',
    'PSA Poverty Magnitudes 2018/2021/2023 (poor population, thousands)',
    'BLGF LDRRMF by LGU 2018–2025 (appropriations and expenditures, nominal PHP)',
    'BetterGov.PH DPWH contracts 2016–2026 (geotagged coordinates; flood-control budgets)',
  ],
  notes: {
    popEstK: 'Derived: poor population ÷ poverty incidence. Approximate.',
    ldrrmf: 'Sum of all LGUs (province, cities, municipalities) reporting under the province name. HUCs may be listed separately in poverty data.',
    coords: 'Median of geotagged DPWH contract coordinates in the province; a stand-in for the province centroid.',
  },
  dpwhRowsRead: dpwhRows,
  provinces: out,
}, null, 0));

console.log(`provinces: ${out.length}; DPWH rows: ${dpwhRows}`);
console.log('no coords:', missing.coords.join(', ') || '—');
console.log('no LDRRMF 2023:', missing.ldrrmf.join(', ') || '—');
console.log('HUCs excluded from LDRRMF:', [...excludedHuc].join(' | '));
console.log('LDRRMF province names not matched:', [...unmatchedLdr].slice(0, 40).join(' | '));
