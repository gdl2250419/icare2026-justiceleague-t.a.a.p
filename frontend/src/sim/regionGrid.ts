/**
 * Rasterises the backend's region polygons (/api/regions) once, at about 1 km, so the map can
 * answer "which region is this point in?" in O(1) for hover, click and tile painting.
 *
 * Each region is drawn in its own exact colour code. Canvas anti-aliasing blends codes along the
 * borders; those pixels decode to no region and are used as the border line itself. A second
 * pass, dilated by a few pixels, gives the land mask the topography uses to hide sea artefacts.
 */
import type { RegionsResponse } from '../api/contract.gen';
import type { Bounds } from './topoTiles';

export interface RegionGrid {
  ids: string[];
  /** index into ids, -1 = sea, -2 = border between regions */
  at(lon: number, lat: number): number;
  isLand(lon: number, lat: number): boolean;
  /** bounds of each region, and a label point that lies inside it */
  bounds: Bounds[];
  label: [number, number][];
}

const W = 1390, H = 1950; // ≈1 km cells over the elevation data's extent

export function buildRegionGrid(geo: RegionsResponse, D: Bounds): RegionGrid {
  const px = (lon: number) => ((lon - D.west) / (D.east - D.west)) * W;
  const py = (lat: number) => ((D.north - lat) / (D.north - D.south)) * H;
  const ids = geo.features.map((f) => f.properties.region_psgc);
  const polys = geo.features.map((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][]);
  const trace = (ctx: CanvasRenderingContext2D, poly: number[][][]) => {
    ctx.beginPath();
    for (const ring of poly) ring.forEach(([lon, lat], i) => (i ? ctx.lineTo(px(lon), py(lat)) : ctx.moveTo(px(lon), py(lat))));
  };
  const canvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c.getContext('2d', { willReadFrequently: true })!; };

  // region codes: index k → colour (k+1)*12 in red, a fixed green and blue, so blends never decode
  const ctx = canvas();
  polys.forEach((mp, k) => {
    ctx.fillStyle = `rgb(${(k + 1) * 12}, 77, 155)`;
    for (const poly of mp) { trace(ctx, poly); ctx.fill('evenodd'); }
  });
  const px4 = ctx.getImageData(0, 0, W, H).data;
  const grid = new Int8Array(W * H).fill(-1);
  for (let i = 0; i < W * H; i++) {
    const a = px4[i * 4 + 3];
    if (!a) continue;
    const r = px4[i * 4], g = px4[i * 4 + 1], b = px4[i * 4 + 2];
    const k = r / 12 - 1;
    grid[i] = a === 255 && g === 77 && b === 155 && Number.isInteger(k) && k >= 0 && k < ids.length ? k : -2;
  }
  // a blended pixel whose decoded neighbours all belong to one region (a seam between two parts of
  // the same region, or the coast) is that region; only pixels between two regions stay borders
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (grid[i] !== -2) continue;
    let k = -1, mixed = false;
    for (const j of [i - 1, i + 1, i - W, i + W]) {
      const v = grid[j];
      if (v < 0) continue;
      if (k < 0) k = v; else if (v !== k) mixed = true;
    }
    if (k >= 0 && !mixed) grid[i] = k;
  }

  // land mask: every region, with a stroke so small islands survive the coarse elevation data
  const mctx = canvas();
  mctx.fillStyle = mctx.strokeStyle = '#fff';
  mctx.lineWidth = 8;
  mctx.lineJoin = 'round';
  for (const mp of polys) for (const poly of mp) { trace(mctx, poly); mctx.fill('evenodd'); mctx.stroke(); }
  const mask = mctx.getImageData(0, 0, W, H).data;

  // per-region bounds and a label point: the region's cell closest to the mean of its cells
  const n = ids.length;
  const sx = new Float64Array(n), sy = new Float64Array(n), cnt = new Float64Array(n);
  const minX = new Float64Array(n).fill(Infinity), maxX = new Float64Array(n).fill(-Infinity), minY = new Float64Array(n).fill(Infinity), maxY = new Float64Array(n).fill(-Infinity);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = grid[y * W + x];
    if (k < 0) continue;
    sx[k] += x; sy[k] += y; cnt[k]++;
    if (x < minX[k]) minX[k] = x; if (x > maxX[k]) maxX[k] = x; if (y < minY[k]) minY[k] = y; if (y > maxY[k]) maxY[k] = y;
  }
  const lon = (x: number) => D.west + ((x + 0.5) / W) * (D.east - D.west);
  const lat = (y: number) => D.north - ((y + 0.5) / H) * (D.north - D.south);
  const label: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const mx = sx[k] / Math.max(1, cnt[k]), my = sy[k] / Math.max(1, cnt[k]);
    let best = Infinity, bx = mx, by = my;
    for (let y = minY[k]; y <= maxY[k]; y += 2) for (let x = minX[k]; x <= maxX[k]; x += 2) {
      if (grid[y * W + x] !== k) continue;
      const d = (x - mx) ** 2 + (y - my) ** 2;
      if (d < best) { best = d; bx = x; by = y; }
    }
    label.push([lon(bx), lat(by)]);
  }
  const bounds = ids.map((_, k) => ({ west: lon(minX[k]), east: lon(maxX[k]), south: lat(maxY[k]), north: lat(minY[k]) }));

  const cell = (lo: number, la: number) => {
    const x = Math.floor(px(lo)), y = Math.floor(py(la));
    return x >= 0 && y >= 0 && x < W && y < H ? y * W + x : -1;
  };
  return {
    ids, bounds, label,
    at: (lo, la) => { const c = cell(lo, la); return c < 0 ? -1 : grid[c]; },
    isLand: (lo, la) => { const c = cell(lo, la); return c >= 0 && mask[c * 4 + 3] > 0; },
  };
}
