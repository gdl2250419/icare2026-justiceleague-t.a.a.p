/**
 * Topography painted tile by tile, in the browser, at whatever zoom the camera needs.
 *
 * Why: a single pre-rendered image looks pixelated as soon as you zoom in. Here every 256 px
 * Cesium imagery tile is painted on demand from a smooth (bicubic) elevation surface, so slopes,
 * the coastline and contour lines stay sharp at any zoom. The detail is still that of the ~1 km
 * source data; this removes the blocky look, it does not invent new terrain.
 *
 * Three painters share one cached "field" per tile (elevation, slope, land coverage):
 * - relief:   hypsometric tint × hillshade, anti-aliased coastline
 * - contours: 200 m lines, 1,000 m index lines, constant on-screen width
 * - priority: every region in its backend priority-class colour, with white borders
 * - highlight: one region at full strength with a bright outline
 */
import { Credit, Event, GeographicTilingScheme, Math as CMath, Rectangle, type ImageryProvider } from 'cesium';
import type { RegionGrid } from './regionGrid';
import type { Heightfield } from './terrain';

export const DEG_M = 111_320;
export interface Bounds { west: number; east: number; south: number; north: number }

const S = 256; // tile size in px

/* ---------------- colour ramps (lookup tables, for speed) ---------------- */
function lut(ramp: [number, string][], max: number, step: number) {
  const hex = (c: string) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const n = Math.ceil(max / step) + 1, out = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const v = k * step;
    let i = 0;
    while (i < ramp.length - 2 && v > ramp[i + 1][0]) i++;
    const [v0, c0] = ramp[i], [v1, c1] = ramp[i + 1];
    const t = Math.max(0, Math.min(1, (v - v0) / (v1 - v0))), a = hex(c0), b = hex(c1);
    for (let c = 0; c < 3; c++) out[k * 3 + c] = a[c] + (b[c] - a[c]) * t;
  }
  return { out, step, n };
}
// Muted, slightly desaturated blues: calm under the white UI and the warm priority colours.
const LAND = lut([[0, '#6380d9'], [150, '#6f8ade'], [500, '#859de4'], [1000, '#a2b5ec'], [1800, '#c9d4f5'], [2800, '#eef2fd']], 3000, 10);
export const DEEP_SEA = '#2843a6'; // also the globe and background colour, so the painted area has no visible edge
const SEA = lut([[0, '#3c5ac4'], [60, '#3554bd'], [400, '#2f4cb2'], [2500, DEEP_SEA], [7000, DEEP_SEA]], 7000, 20);
const COAST = [214, 223, 252];

/* ---------------- per-tile field ---------------- */
interface Field { h: Float32Array; shade: Float32Array; a: Float32Array; slopePx: Float32Array; inData: Uint8Array; fade: Float32Array; b: Bounds }

/** Light from the north-west, 45° up (cartographic convention). */
const LX = -Math.SQRT1_2 * Math.SQRT1_2, LY = Math.SQRT1_2 * Math.SQRT1_2, LZ = Math.SQRT1_2;
const RELIEF_EMPHASIS = 5; // strong, so ridges and valleys read at national scale

export class FieldSource {
  private cache = new Map<string, Field>();
  private hf: Heightfield;
  private isLand: (lon: number, lat: number) => boolean;
  readonly data: Bounds;
  constructor(hf: Heightfield, isLand: (lon: number, lat: number) => boolean, data: Bounds) {
    this.hf = hf; this.isLand = isLand; this.data = data;
  }

  get(key: string, b: Bounds): Field {
    const hit = this.cache.get(key);
    if (hit) { this.cache.delete(key); this.cache.set(key, hit); return hit; }
    const f = this.compute(b);
    this.cache.set(key, f);
    if (this.cache.size > 28) this.cache.delete(this.cache.keys().next().value!);
    return f;
  }

  /** Masked elevation: the coarse tiles have sea artefacts, gated by the dilated coastline mask. */
  height(lon: number, lat: number, smooth = false) {
    const h = smooth && this.hf.smooth ? this.hf.smooth(lon, lat) : this.hf.sample(lon, lat);
    return h > 0 && !this.isLand(lon, lat) ? -5 : h;
  }

  private compute(b: Bounds): Field {
    const G = S + 2;
    const dLon = (b.east - b.west) / S, dLat = (b.north - b.south) / S;
    const lons = Float64Array.from({ length: G }, (_, j) => b.west + (j - 0.5) * dLon);
    const lats = Float64Array.from({ length: G }, (_, i) => b.north - (i - 0.5) * dLat);
    let z: Float32Array;
    if (this.hf.grid) {
      z = this.hf.grid(lons, lats);
      for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
        const k = i * G + j;
        if (z[k] > 0 && !this.isLand(lons[j], lats[i])) z[k] = -5; // sea artefact gate
      }
    } else {
      z = new Float32Array(G * G);
      for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) z[i * G + j] = this.height(lons[j], lats[i], true);
    }
    const fade = new Float32Array(S * S);
    const h = new Float32Array(S * S), shade = new Float32Array(S * S), a = new Float32Array(S * S), slopePx = new Float32Array(S * S), inData = new Uint8Array(S * S);
    const dym = dLat * DEG_M;
    for (let y = 0; y < S; y++) {
      const lat = b.north - (y + 0.5) * dLat;
      const dxm = dLon * DEG_M * Math.cos(CMath.toRadians(lat));
      for (let x = 0; x < S; x++) {
        const i = y * S + x, c = (y + 1) * G + (x + 1);
        const lon = b.west + (x + 0.5) * dLon;
        inData[i] = lon >= this.data.west && lon <= this.data.east && lat >= this.data.south && lat <= this.data.north ? 1 : 0;
        // feather the painted area into the plain globe over the last 1.5°
        const edge = Math.min(lon - this.data.west, this.data.east - lon, lat - this.data.south, this.data.north - lat);
        fade[i] = Math.max(0, Math.min(1, edge / 1.5));
        const hv = z[c];
        const gx = (z[c + 1] - z[c - 1]) / (2 * dxm), gy = (z[c - G] - z[c + G]) / (2 * dym); // metres per metre, +y north
        const ex = gx * RELIEF_EMPHASIS, ey = gy * RELIEF_EMPHASIS, len = Math.hypot(ex, ey, 1);
        h[i] = hv;
        shade[i] = Math.max(0, (-ex * LX - ey * LY + LZ) / len);
        const sp = Math.hypot(gx * dxm, gy * dym); // metres of elevation change across one pixel
        slopePx[i] = sp;
        a[i] = Math.max(0, Math.min(1, hv / (sp + 0.4) + 0.5)); // anti-aliased land coverage at the 0 m line
      }
    }
    return { h, shade, a, slopePx, inData, fade, b };
  }
}

/* ---------------- painters ---------------- */
type Painter = (img: ImageData, f: Field) => void;

export const paintRelief: Painter = (img, f) => {
  const d = img.data;
  for (let i = 0; i < S * S; i++) {
    if (!f.inData[i]) continue;
    const hv = f.h[i], a = f.a[i], s = f.shade[i];
    const li = Math.min(LAND.n - 1, Math.max(0, Math.round(hv / LAND.step))) * 3;
    const si = Math.min(SEA.n - 1, Math.max(0, Math.round(-hv / SEA.step))) * 3;
    // flat ground (s ≈ 0.71) keeps its true colour; shadowed slopes go to 45%, lit slopes up to 125%
    const ls = 0.45 + 0.8 * s, ss = 0.96 + 0.06 * s;
    let r = SEA.out[si] * ss * (1 - a) + LAND.out[li] * ls * a;
    let g = SEA.out[si + 1] * ss * (1 - a) + LAND.out[li + 1] * ls * a;
    let bb = SEA.out[si + 2] * ss * (1 - a) + LAND.out[li + 2] * ls * a;
    const edge = 1 - Math.abs(2 * a - 1); // 1 exactly on the coastline, fading over ~1 px
    r += (COAST[0] - r) * edge * 0.85; g += (COAST[1] - g) * edge * 0.85; bb += (COAST[2] - bb) * edge * 0.85;
    const o = i * 4;
    d[o] = r; d[o + 1] = g; d[o + 2] = bb; d[o + 3] = 255 * Math.max(f.fade[i], a);
  }
};

export const paintContours: Painter = (img, f) => {
  const d = img.data;
  for (let i = 0; i < S * S; i++) {
    if (!f.inData[i] || f.a[i] < 0.5) continue;
    const v = f.h[i] / 200, k = Math.round(v);
    if (k <= 0) continue;
    const gv = f.slopePx[i] / 200; // contour intervals per pixel
    if (gv < 1e-5) continue;
    const dist = Math.abs(v - k) / gv; // pixels to the nearest contour line
    const index = k % 5 === 0;
    const half = index ? 0.9 : 0.55;
    let alpha = Math.max(0, Math.min(1, half + 0.5 - dist));
    alpha *= Math.max(0, Math.min(1, (0.4 - gv) / 0.25)); // fade where lines would crowd into moiré
    if (alpha <= 0) continue;
    const o = i * 4;
    d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = alpha * (index ? 150 : 85);
  }
};

/** Highlight for one region (Von Restorff): its own colour at full strength and a bright outline. */
export function highlightPainter(grid: RegionGrid, k: number, color: string): { paint: Painter; bounds: Bounds } {
  const c = hexRgb(color);
  const bb = grid.bounds[k];
  const bounds = { west: bb.west - 0.3, east: bb.east + 0.3, south: bb.south - 0.3, north: bb.north + 0.3 };
  const paint: Painter = (img, f) => {
    const d = img.data, b = f.b;
    const dLon = (b.east - b.west) / S, dLat = (b.north - b.south) / S;
    // outline width ≈ 1.5 screen px, or one ~1 km grid cell when zoomed far in
    const ox = Math.max(dLon * 1.5, 0.006), oy = Math.max(dLat * 1.5, 0.006);
    for (let y = 0; y < S; y++) {
      const lat = b.north - (y + 0.5) * dLat;
      for (let x = 0; x < S; x++) {
        const i = y * S + x, lon = b.west + (x + 0.5) * dLon;
        if (grid.at(lon, lat) !== k) continue;
        const edge = grid.at(lon + ox, lat) !== k || grid.at(lon - ox, lat) !== k || grid.at(lon, lat + oy) !== k || grid.at(lon, lat - oy) !== k;
        const o = i * 4;
        if (edge) { d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = 250; continue; }
        const a = f.a[i];
        if (a <= 0.02) continue;
        const s = 0.6 + 0.57 * f.shade[i];
        d[o] = Math.min(255, c[0] * s); d[o + 1] = Math.min(255, c[1] * s); d[o + 2] = Math.min(255, c[2] * s);
        d[o + 3] = 245 * a;
      }
    }
  };
  return { paint, bounds };
}

/**
 * Every region filled with its own colour (null: left unpainted), with a thin white outline: the
 * storm-risk layer. One layer for all regions, so the map repaints once when the scores change.
 */
export function regionFillPainter(grid: RegionGrid, colors: (string | null)[], opacity = 0.72): Painter {
  const rgb = colors.map((c) => (c ? hexRgb(c) : null));
  return (img, f) => {
    const d = img.data, b = f.b;
    const dLon = (b.east - b.west) / S, dLat = (b.north - b.south) / S;
    const ox = Math.max(dLon, 0.006), oy = Math.max(dLat, 0.006);
    for (let y = 0; y < S; y++) {
      const lat = b.north - (y + 0.5) * dLat;
      for (let x = 0; x < S; x++) {
        const lon = b.west + (x + 0.5) * dLon, k = grid.at(lon, lat);
        const c = k >= 0 ? rgb[k] : null;
        if (!c) continue;
        const i = y * S + x, o = i * 4;
        const edge = grid.at(lon + ox, lat) !== k || grid.at(lon - ox, lat) !== k || grid.at(lon, lat + oy) !== k || grid.at(lon, lat - oy) !== k;
        if (edge) { d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = 170; continue; }
        const a = f.a[i];
        if (a <= 0.02) continue;
        const s = 0.6 + 0.57 * f.shade[i];
        d[o] = Math.min(255, c[0] * s); d[o + 1] = Math.min(255, c[1] * s); d[o + 2] = Math.min(255, c[2] * s);
        d[o + 3] = 255 * opacity * a;
      }
    }
  };
}

const hexRgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/* ---------------- cooperative scheduler: paints a few tiles per slice, never blocks a frame for long ---------------- */
const queue: (() => void)[] = [];
let pumping = false;
function pump() {
  const t0 = performance.now();
  // newest first: the camera asks for the detailed tiles last, and those are the ones on screen
  while (queue.length && performance.now() - t0 < 10) queue.pop()!();
  if (queue.length) setTimeout(pump, 0); else pumping = false;
}
function schedule<T>(job: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    queue.push(() => { try { resolve(job()); } catch (e) { reject(e); } });
    if (!pumping) { pumping = true; setTimeout(pump, 0); }
  });
}

let blank: HTMLCanvasElement | null = null;
const blankTile = () => {
  if (!blank) { blank = document.createElement('canvas'); blank.width = blank.height = 1; }
  return blank;
};

/** A Cesium imagery provider whose tiles are painted on demand. */
export function paintedImagery(source: FieldSource, painter: Painter, bounds: Bounds, credit?: string): ImageryProvider {
  const tilingScheme = new GeographicTilingScheme();
  const rect = Rectangle.fromDegrees(bounds.west, bounds.south, bounds.east, bounds.north);
  const provider = {
    tilingScheme,
    rectangle: rect,
    tileWidth: S,
    tileHeight: S,
    minimumLevel: 0,
    maximumLevel: 14,
    tileDiscardPolicy: undefined,
    errorEvent: new Event(),
    credit: credit ? new Credit(credit) : undefined,
    proxy: undefined,
    hasAlphaChannel: true,
    getTileCredits: () => [],
    pickFeatures: () => undefined,
    requestImage: (x: number, y: number, level: number) => {
      const r = tilingScheme.tileXYToRectangle(x, y, level);
      const b = { west: CMath.toDegrees(r.west), east: CMath.toDegrees(r.east), south: CMath.toDegrees(r.south), north: CMath.toDegrees(r.north) };
      if (b.east < bounds.west || b.west > bounds.east || b.north < bounds.south || b.south > bounds.north) return Promise.resolve(blankTile());
      return schedule(() => {
        const f = source.get(`${level}/${x}/${y}`, b);
        const img = new ImageData(S, S);
        painter(img, f);
        const c = document.createElement('canvas');
        c.width = c.height = S;
        c.getContext('2d')!.putImageData(img, 0, 0);
        return c;
      });
    },
  };
  return provider as unknown as ImageryProvider;
}
