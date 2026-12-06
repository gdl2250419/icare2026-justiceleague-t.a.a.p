/**
 * Real terrain from bundled elevation tiles (AWS Terrain Tiles / Mapzen "terrarium", zoom 7).
 * See public/terrain/SOURCE.md for the source and attribution.
 *
 * The tiles are stitched on a canvas in the browser (no decoder dependency). If loading fails
 * (for example when the app is opened from file://, where canvas reads are blocked), the caller
 * shows the map without relief, so the 3D view never breaks.
 */

const Z = 7, N = 2 ** Z;
const X0 = 105, X1 = 109, Y0 = 56, Y1 = 62;
const COLS = X1 - X0 + 1, ROWS = Y1 - Y0 + 1;

export interface Heightfield {
  /** Bilinear: fast, used for meshes. */
  sample: (lon: number, lat: number) => number;
  /** Bicubic (Catmull-Rom): smooth slopes, used where shading would otherwise show the 1 km data grid. */
  smooth?: (lon: number, lat: number) => number;
  /** Bicubic over a regular lon × lat grid: the projection is done once per row and column (fast). */
  grid?: (lons: Float64Array, lats: Float64Array) => Float32Array;
}

let cached: Promise<Heightfield> | null = null;

/** Loads and decodes the tiles once per session. Cached, so the second 3D view opens instantly. */
export function loadHeightfield(): Promise<Heightfield> {
  if (cached) return cached;
  cached = new Promise<Heightfield>((resolve, reject) => {
    const W = COLS * 256, H = ROWS * 256;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) { reject(new Error('2D canvas unavailable')); return; }
    let pending = COLS * ROWS, failed = false;
    for (let x = X0; x <= X1; x++) {
      for (let y = Y0; y <= Y1; y++) {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, (x - X0) * 256, (y - Y0) * 256);
          if (--pending === 0 && !failed) {
            try {
              const d = ctx.getImageData(0, 0, W, H).data;
              const elev = new Float32Array(W * H);
              for (let i = 0; i < W * H; i++) elev[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
              resolve({ sample: (lon, lat) => bilinear(elev, W, H, lon, lat), smooth: (lon, lat) => bicubic(elev, W, H, lon, lat), grid: (lons, lats) => bicubicGrid(elev, W, H, lons, lats) });
            } catch (e) { reject(e); }
          }
        };
        img.onerror = () => { failed = true; reject(new Error(`terrain tile ${x}/${y} failed`)); };
        img.src = `./terrain/${Z}/${x}/${y}.png`;
      }
    }
  });
  cached.catch(() => { cached = null; }); // allow a retry later
  return cached;
}

function toPx(W: number, H: number, lon: number, lat: number) {
  const fx = ((lon + 180) / 360) * N - X0;
  const r = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N - Y0;
  return [Math.max(1, Math.min(W - 3, fx * 256)), Math.max(1, Math.min(H - 3, fy * 256))]; // same pixel origin as bilinear()
}

const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
  p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

function bicubic(elev: Float32Array, W: number, H: number, lon: number, lat: number): number {
  const [px, py] = toPx(W, H, lon, lat);
  const x1 = Math.floor(px), y1 = Math.floor(py), tx = px - x1, ty = py - y1;
  const row = (y: number) => {
    const i = y * W + x1;
    return cr(elev[i - 1], elev[i], elev[i + 1], elev[i + 2], tx);
  };
  return cr(row(y1 - 1), row(y1), row(y1 + 1), row(y1 + 2), ty);
}

function bicubicGrid(elev: Float32Array, W: number, H: number, lons: Float64Array, lats: Float64Array): Float32Array {
  const nx = lons.length, ny = lats.length, out = new Float32Array(nx * ny);
  const xs = new Float64Array(nx), ys = new Float64Array(ny);
  for (let j = 0; j < nx; j++) xs[j] = toPx(W, H, lons[j], 0)[0];
  for (let i = 0; i < ny; i++) ys[i] = toPx(W, H, LON_ANY, lats[i])[1];
  for (let i = 0; i < ny; i++) {
    const y1 = Math.floor(ys[i]), ty = ys[i] - y1;
    for (let j = 0; j < nx; j++) {
      const x1 = Math.floor(xs[j]), tx = xs[j] - x1;
      let acc0 = 0, acc1 = 0, acc2 = 0, acc3 = 0;
      for (let r = -1; r <= 2; r++) {
        const k = (y1 + r) * W + x1;
        const v = cr(elev[k - 1], elev[k], elev[k + 1], elev[k + 2], tx);
        if (r === -1) acc0 = v; else if (r === 0) acc1 = v; else if (r === 1) acc2 = v; else acc3 = v;
      }
      out[i * nx + j] = cr(acc0, acc1, acc2, acc3, ty);
    }
  }
  return out;
}
const LON_ANY = 122;

function bilinear(elev: Float32Array, W: number, H: number, lon: number, lat: number): number {
  const fx = ((lon + 180) / 360) * N - X0;
  const r = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N - Y0;
  const px = Math.max(0, Math.min(W - 1.001, fx * 256)), py = Math.max(0, Math.min(H - 1.001, fy * 256));
  const x0 = Math.floor(px), y0 = Math.floor(py), tx = px - x0, ty = py - y0;
  const i = y0 * W + x0;
  const a = elev[i], b = elev[i + 1], c = elev[i + W], d = elev[i + W + 1];
  return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
}
