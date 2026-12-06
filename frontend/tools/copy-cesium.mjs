/**
 * Copies CesiumJS's static runtime files (web workers, textures, widget CSS, third-party wasm)
 * into public/cesium so the app serves them itself and runs offline. Runs before dev and build.
 * The copy is generated, so public/cesium is git-ignored.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules/cesium/Build/Cesium');
const dest = join(root, 'public/cesium');
const version = JSON.parse(readFileSync(join(root, 'node_modules/cesium/package.json'), 'utf8')).version;
const stamp = join(dest, '.version');

if (existsSync(stamp) && readFileSync(stamp, 'utf8') === version) {
  console.log(`[copy-cesium] public/cesium already at ${version}`);
} else {
  mkdirSync(dest, { recursive: true });
  for (const d of ['Workers', 'ThirdParty', 'Assets', 'Widgets']) cpSync(join(src, d), join(dest, d), { recursive: true });
  writeFileSync(stamp, version);
  console.log(`[copy-cesium] copied Cesium ${version} static files to public/cesium`);
}
