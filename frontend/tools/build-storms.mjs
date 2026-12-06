#!/usr/bin/env node
/**
 * Builds src/data/generated/storms.json: every tropical cyclone since 1977 whose best track entered
 * the Philippine Area of Responsibility (PAR), from NOAA IBTrACS v04r01 (Western Pacific file).
 *
 *   node tools/build-storms.mjs <path/to/ibtracs.WP.list.v04r01.csv> [path/to/pagasa-names.json]
 *
 * The raw CSV (~115 MB) is NOT committed; download it from
 * https://www.ncei.noaa.gov/products/international-best-track-archive (public domain).
 *
 * Per storm we keep (all derived from IBTrACS, nothing estimated by hand):
 * - 6-hourly points: hours since start, lat, lon, 10-min wind (km/h), pressure (hPa) and a
 *   damaging-wind radius (km).
 *   · Wind: WMO/JMA 10-min wind. Where JMA has none (provisional recent storms, some TDs), the US
 *     1-min wind × 0.88 (WMO conversion factor) is used and the point is flagged.
 *   · Radius: the mean of the JTWC 50-kt (≈93 km/h, storm-force) wind radii when all four quadrants
 *     exist (mostly 2004 onwards). Otherwise the app's illustrative wind-radius rule is used
 *     client-side, and the storm is flagged so the UI can say so.
 * - Peak 10-min wind and PAGASA category, dates, whether the centre crossed Philippine land
 *   (Natural Earth coastline), and the provinces whose centre came within the damaging-wind radius.
 * - PAGASA local name only when it comes from a source (pagasa-names.json from the PAGASA bulletin
 *   archive, or the nine storms already mapped in src/data/cyclones.ts). Never guessed.
 */
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [csvPath, namesPath] = process.argv.slice(2);
if (!csvPath) { console.error('usage: node tools/build-storms.mjs <ibtracs.WP.list.v04r01.csv> [pagasa-names.json]'); process.exit(1); }

const FIRST_SEASON = 1977; // JMA 10-min winds are consistent from here
const KT = 1.852, NM = 1.852;
/** PAR boundary (PAGASA). */
const PAR = [[120, 25], [135, 25], [135, 5], [115, 5], [115, 15], [120, 21], [120, 25]];
/** PAGASA local names already used in the app (src/data/cyclones.ts), keyed by international name + year. */
const MANUAL = { 'HAIYAN 2013': 'Yolanda', 'RAI 2021': 'Odette', 'BOPHA 2012': 'Pablo', 'MANGKHUT 2018': 'Ompong', 'HAIMA 2016': 'Lawin', 'GONI 2020': 'Rolly', 'VAMCO 2020': 'Ulysses', 'KAMMURI 2019': 'Tisoy', 'NORU 2022': 'Karding' };

const outline = JSON.parse(fs.readFileSync(path.join(root, 'src/data/generated/ph-outline.json'), 'utf8'));
const provinces = JSON.parse(fs.readFileSync(path.join(root, 'src/data/generated/provinces.json'), 'utf8')).provinces
  .filter((p) => p.lat != null && p.lon != null);
const pagasa = namesPath && fs.existsSync(namesPath) ? JSON.parse(fs.readFileSync(namesPath, 'utf8')) : {};

const inRing = (x, y, ring) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const inPAR = (lon, lat) => inRing(lon, lat, PAR);
const onPhLand = (lon, lat) => outline.geometry.coordinates.some((poly) => inRing(lon, lat, poly[0]) && !poly.slice(1).some((h) => inRing(lon, lat, h)));
const hav = (la1, lo1, la2, lo2) => {
  const r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
};
/** Same rule as src/lib/geo.ts windRadiusKm, used only when JTWC radii are missing; 0 below storm force. */
const fallbackRadius = (w) => (w == null || w < 89 ? 0 : Math.max(60, Math.min(180, w * 0.6)));
const category = (w) => (w == null ? 'TD' : w >= 185 ? 'STY' : w >= 118 ? 'TY' : w >= 89 ? 'STS' : w >= 62 ? 'TS' : 'TD');
const num = (s) => { const v = parseFloat(s); return Number.isFinite(v) ? v : null; };

const rl = readline.createInterface({ input: fs.createReadStream(csvPath), crlfDelay: Infinity });
let head = null, row = 0, newest = '';
const storms = new Map();
for await (const line of rl) {
  row++;
  if (row === 1) { head = Object.fromEntries(line.split(',').map((h, i) => [h.trim(), i])); continue; }
  if (row === 2) continue; // units
  const c = line.split(',');
  const season = +c[head.SEASON];
  if (season < FIRST_SEASON) continue;
  const type = c[head.TRACK_TYPE].trim();
  if (type !== 'main' && type !== 'PROVISIONAL' && type !== 'US-PROVISIONAL') continue; // provisional = recent, not yet final
  const iso = c[head.ISO_TIME];
  if (iso > newest) newest = iso;
  const sid = c[head.SID];
  let s = storms.get(sid);
  if (!s) { s = { sid, name: c[head.NAME].trim(), season, provisional: type !== 'main', atcf: c[head.USA_ATCF_ID].trim(), rows: [] }; storms.set(sid, s); }
  let wind = num(c[head.WMO_WIND]) ?? num(c[head.TOKYO_WIND]);
  let est = false;
  if (wind == null && num(c[head.USA_WIND]) != null) { wind = num(c[head.USA_WIND]) * 0.88; est = true; }
  const quad = (k) => ['NE', 'SE', 'SW', 'NW'].map((q) => num(c[head[`USA_${k}_${q}`]]));
  const r50 = quad('R50');
  s.rows.push({
    iso, lat: +c[head.LAT], lon: +c[head.LON],
    wind: wind == null ? null : wind * KT, est,
    pres: num(c[head.WMO_PRES]) ?? num(c[head.TOKYO_PRES]) ?? num(c[head.USA_PRES]),
    r50: r50.every((v) => v != null) ? (r50.reduce((a, b) => a + b, 0) / 4) * NM : null,
    usaWind: num(c[head.USA_WIND]),
  });
}

const builtAt = new Date();
const newestMs = Date.parse(`${newest.replace(' ', 'T')}Z`);
const out = [];
for (const s of storms.values()) {
  if (!s.rows.some((r) => inPAR(r.lon, r.lat))) continue;
  const t0 = Date.parse(`${s.rows[0].iso.replace(' ', 'T')}Z`);
  const hrs = (r) => (Date.parse(`${r.iso.replace(' ', 'T')}Z`) - t0) / 3.6e6;
  // radius: JTWC 50-kt radius where reported (and the storm still has 50-kt winds), else the fallback rule
  for (const r of s.rows) {
    const usaR = r.r50 != null && (r.usaWind ?? 0) >= 50 ? r.r50 : null;
    r.r = usaR ?? fallbackRadius(r.wind);
    r.rEst = usaR == null;
  }
  const peak = s.rows.reduce((m, r) => (r.wind != null && r.wind > (m?.wind ?? -1) ? r : m), null);
  const minPres = Math.min(...s.rows.map((r) => r.pres ?? Infinity));
  const landfall = s.rows.some((r) => onPhLand(r.lon, r.lat));
  // provinces within the damaging-wind radius of the track (1-hour steps between the records)
  const hit = new Set();
  for (let i = 0; i < s.rows.length - 1; i++) {
    const a = s.rows[i], b = s.rows[i + 1];
    const steps = Math.max(1, Math.round(hrs(b) - hrs(a)));
    for (let k = 0; k < steps; k++) {
      const f = k / steps, lat = a.lat + (b.lat - a.lat) * f, lon = a.lon + (b.lon - a.lon) * f, rr = a.r + (b.r - a.r) * f;
      if (rr <= 0 || lat < 3 || lat > 23 || lon < 115 || lon > 129) continue;
      for (const p of provinces) if (!hit.has(p.id) && hav(lat, lon, p.lat, p.lon) <= rr) hit.add(p.id);
    }
  }
  const synoptic = s.rows.filter((r, i) => /(00|06|12|18):00:00$/.test(r.iso) || i === s.rows.length - 1);
  const lastMs = Date.parse(`${s.rows.at(-1).iso.replace(' ', 'T')}Z`);
  // "incoming" = a provisional track still being updated when the data was built (within 2 days of the
  // newest record, and that record no older than 7 days). Offline, this is a snapshot, and the UI says so.
  const incoming = s.provisional && newestMs - lastMs <= 2 * 864e5 && builtAt - newestMs <= 7 * 864e5;
  const intl = s.name === 'NOT_NAMED' || s.name === 'UNNAMED' ? null : s.name;
  const key = `${intl} ${s.season}`;
  const local = pagasa[s.sid]?.name ?? (intl && MANUAL[key]) ?? null;
  out.push({
    id: s.sid,
    intl: intl ? intl[0] + intl.slice(1).toLowerCase().replace(/[-:]./g, (m) => m.toUpperCase()) : null,
    local,
    localSrc: pagasa[s.sid] ? 'pagasa-bulletin' : local ? 'app' : null,
    jtwc: s.atcf || null,
    year: s.season,
    start: s.rows[0].iso.slice(0, 10),
    end: s.rows.at(-1).iso.slice(0, 10),
    t0: new Date(t0).toISOString(),
    peakWind: peak ? Math.round(peak.wind) : null,
    peakCat: category(peak?.wind ?? null),
    minPres: Number.isFinite(minPres) ? Math.round(minPres) : null,
    landfall,
    provinces: [...hit],
    status: incoming ? 'incoming' : 'past',
    provisional: s.provisional,
    windEst: !!peak?.est, // peak wind converted from the US 1-min wind (no JMA value)
    radiusEst: synoptic.some((r) => r.r > 0 && r.rEst),
    // [hours, lat×10, lon×10, wind km/h | null, pressure hPa | null, damaging radius km]
    pts: synoptic.map((r) => [Math.round(hrs(r) * 10) / 10, Math.round(r.lat * 10), Math.round(r.lon * 10), r.wind == null ? null : Math.round(r.wind), r.pres == null ? null : Math.round(r.pres), Math.round(r.r)]),
  });
}
out.sort((a, b) => b.t0.localeCompare(a.t0));
const file = path.join(root, 'src/data/generated/storms.json');
fs.writeFileSync(file, JSON.stringify({
  source: 'NOAA NCEI IBTrACS v04r01, Western Pacific (public domain); PAGASA local names from the PAGASA bulletin archive (github.com/pagasa-parser/bulletin-archive) where matched',
  newestRecord: newest,
  built: builtAt.toISOString().slice(0, 10),
  firstSeason: FIRST_SEASON,
  storms: out,
}));
const named = out.filter((s) => s.local).length;
console.log(`${out.length} storms in PAR since ${FIRST_SEASON} · ${out.filter((s) => s.landfall).length} landfalls · ${named} with PAGASA names · ${out.filter((s) => s.status === 'incoming').length} incoming · newest record ${newest} · ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
