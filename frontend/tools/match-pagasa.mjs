#!/usr/bin/env node
/**
 * Matches PAGASA local storm names to IBTrACS storms, from PAGASA's own bulletins.
 *
 *   node tools/match-pagasa.mjs <folder of first bulletins> <ibtracs.WP.list.v04r01.csv>
 *
 * Bulletins: github.com/pagasa-parser/bulletin-archive (2020 onwards). The folder holds the first
 * bulletin of each storm, named <yy-TCnn>_<LocalName>.pdf. For each one we read the issue time, the
 * storm centre (lat/lon) and, when the bulletin gives it, the international name, then pick the
 * IBTrACS storm whose track is closest to that centre within ±9 h. A match is kept only if it is
 * within 200 km, and, when the bulletin names the storm internationally, only if the names agree.
 * Writes tools/pagasa-names.json: { [IBTrACS SID]: { name, bulletin, intl, km } }.
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import readline from 'readline';
import { fileURLToPath } from 'url';

const [dir, csvPath] = process.argv.slice(2);
if (!dir || !csvPath) { console.error('usage: node tools/match-pagasa.mjs <bulletin folder> <ibtracs csv>'); process.exit(1); }
const here = path.dirname(fileURLToPath(import.meta.url));

/** Text of a PDF: inflate Flate streams, keep the string operands of Tj / TJ. */
function pdfText(file) {
  const buf = fs.readFileSync(file);
  const out = [];
  let i = 0;
  while ((i = buf.indexOf('stream', i)) !== -1) {
    let s = i + 6;
    if (buf[s] === 13) s++;
    if (buf[s] === 10) s++;
    const e = buf.indexOf('endstream', s);
    if (e < 0) break;
    try {
      const txt = zlib.inflateSync(buf.subarray(s, e)).toString('latin1');
      for (const m of txt.matchAll(/\[(.*?)\]\s*TJ|\((.*?)\)\s*Tj/gs)) {
        const seg = m[1] ?? `(${m[2]})`;
        for (const t of seg.matchAll(/\(((?:\\.|[^\\)])*)\)/g)) out.push(t[1].replace(/\\(.)/g, '$1'));
        out.push(' ');
      }
    } catch { /* not a Flate stream */ }
    i = e + 9;
  }
  return out.join('').replace(/\s+/g, ' ');
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function parseBulletin(text, local) {
  // digits are often split by spaces in the PDF text ("1 3 4 . 4")
  const t = text.replace(/(\d)\s+(?=[\d.])/g, '$1').replace(/\.\s+(?=\d)/g, '.');
  const iss = t.match(/Issued at\s*(\d{1,2}):(\d{2})\s*([AP])\s*\.?\s*M\s*\.?\s*,?\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i);
  // the storm's own centre: the first coordinates after 'Location of Center' (other storms may be listed earlier)
  const at = t.search(/LOCATION OF (?:THE )?CENT(?:ER|RE)|CENTER OF .{0,60}?WAS (?:ESTIMATED|LOCATED)/i);
  const pos = (at >= 0 ? t.slice(at) : t).match(/\(\s*(\d{1,2}\.\d)\s*°?\s*N\s*,\s*(\d{3}\.\d)\s*°?\s*E\s*\)/i);
  if (!iss || !pos) return null;
  let h = +iss[1] % 12; if (iss[3].toUpperCase() === 'P') h += 12;
  const mon = MONTHS.indexOf(iss[5].toLowerCase());
  if (mon < 0) return null;
  const utc = Date.UTC(+iss[6], mon, +iss[4], h - 8, +iss[2]); // PHT = UTC+8
  // international name: 'SEVERE TROPICAL STORM RAI HAS ENTERED' or 'KRISTINE (TRAMI)'
  const NOT_NAMES = new Set(['PAR', 'TCWS', 'PAGASA', 'MSW', 'PHT']);
  const cand = t.match(/(?:TYPHOON|TROPICAL STORM|TROPICAL DEPRESSION)\s+([A-Z][A-Z-]{2,})\s+HAS ENTERED/)?.[1]
    ?? t.match(new RegExp(`\\b${local.toUpperCase()}\\s*\\(\\s*([A-Z][A-Z-]{2,})\\s*\\)`))?.[1] ?? null;
  const intl = cand && !NOT_NAMES.has(cand) && cand !== local.toUpperCase() ? cand : null;
  return { utc, lat: +pos[1], lon: +pos[2], intl };
}

const hav = (la1, lo1, la2, lo2) => {
  const r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
};

// IBTrACS records from 2020 on (the bulletin archive starts in 2020)
const rows = [];
let head = null, n = 0;
for await (const line of readline.createInterface({ input: fs.createReadStream(csvPath), crlfDelay: Infinity })) {
  n++;
  if (n === 1) { head = Object.fromEntries(line.split(',').map((h, i) => [h.trim(), i])); continue; }
  if (n === 2) continue;
  const c = line.split(',');
  if (+c[head.SEASON] < 2020) continue;
  const type = c[head.TRACK_TYPE].trim();
  if (type !== 'main' && type !== 'PROVISIONAL' && type !== 'US-PROVISIONAL') continue; // provisional = recent, not yet final
  rows.push({ sid: c[head.SID], name: c[head.NAME].trim(), ms: Date.parse(`${c[head.ISO_TIME].replace(' ', 'T')}Z`), lat: +c[head.LAT], lon: +c[head.LON] });
}

const result = {}, report = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.pdf')).sort()) {
  const [bulletin, name] = f.replace(/\.pdf$/, '').split('_');
  const text = pdfText(path.join(dir, f));
  // a few archive files are mislabelled: the bulletin itself must carry the local name
  if (!text.slice(0, 900).replace(/\s+/g, '').toUpperCase().includes(name.toUpperCase())) { report.push(`${f}: bulletin header does not name ${name}`); continue; }
  const b = parseBulletin(text, name);
  if (!b) { report.push(`${f}: could not read time/position`); continue; }
  let best = null;
  for (const r of rows) {
    if (Math.abs(r.ms - b.utc) > 9 * 3.6e6) continue;
    const km = hav(b.lat, b.lon, r.lat, r.lon);
    if (!best || km < best.km) best = { ...r, km };
  }
  if (!best || best.km > 200) { report.push(`${f}: no IBTrACS storm within 200 km (${b.lat}N ${b.lon}E)`); continue; }
  if (b.intl && best.name !== 'NOT_NAMED' && b.intl !== best.name) { report.push(`${f}: name mismatch, bulletin ${b.intl} vs IBTrACS ${best.name}`); continue; }
  if (result[best.sid]) { report.push(`${f}: ${best.sid} already matched to ${result[best.sid].name}`); continue; }
  result[best.sid] = { name, bulletin, intl: b.intl, km: Math.round(best.km) };
}
fs.writeFileSync(path.join(here, 'pagasa-names.json'), JSON.stringify(result, null, 1));
console.log(`${Object.keys(result).length} matched`);
for (const r of report) console.log('  skipped', r);
