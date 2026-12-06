#!/usr/bin/env node
/**
 * extract-outline.mjs — pulls the Philippines polygon (ISO 608) out of Natural Earth 1:50m
 * (world-atlas package, public domain) so the app ships a ~60 KB outline instead of the whole world.
 * Output: src/data/generated/ph-outline.json (GeoJSON MultiPolygon, [lon, lat] rings)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';
const require = createRequire(import.meta.url);
const world = require('world-atlas/countries-50m.json');
const fc = feature(world, world.objects.countries);
const ph = fc.features.find((f) => f.id === '608');
if (!ph) throw new Error('Philippines not found in world-atlas');
// round to 3 decimals (~100 m) to keep the file small
const round = (c) => c.map((ring) => ring.map((pt) => [+pt[0].toFixed(3), +pt[1].toFixed(3)]));
const coords = ph.geometry.type === 'Polygon' ? [round(ph.geometry.coordinates)] : ph.geometry.coordinates.map(round);
const out = { type: 'Feature', properties: { name: 'Philippines', source: 'Natural Earth 1:50m via world-atlas (public domain)' }, geometry: { type: 'MultiPolygon', coordinates: coords } };
fs.writeFileSync(path.resolve('src/data/generated/ph-outline.json'), JSON.stringify(out));
console.log('polygons:', coords.length, 'bytes:', JSON.stringify(out).length);
