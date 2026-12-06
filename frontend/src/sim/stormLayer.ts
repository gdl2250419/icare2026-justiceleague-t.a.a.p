/**
 * Cyclone overlay for the Cesium map, drawn from one backend storm file (/api/storms/<sid>,
 * etl/s11_ui_storms.py): the PAR outline, the track, and at each moment the storm's own wind-field
 * outlines (outer = 34 kt for JTWC or 30 kt for JMA, plus 50 kt and 64 kt where the backend has them).
 *
 * Nothing about the storm is computed here. Between two backend frames the centre glides in a
 * straight line so the animation is smooth, and the outlines of the latest frame move with it;
 * every value shown (wind, category, pressure, radius) is the latest frame's, as given.
 *
 * Everything floats at one altitude (STORM_H) above the exaggerated terrain, so it reads as a
 * separate "weather" layer. The cloud vortex is a picture scaled to the backend's outer radius,
 * and is not drawn when the backend has no size for the storm.
 */
import {
  CallbackProperty, Cartesian3, Color, ColorMaterialProperty, Entity, ImageMaterialProperty, PolylineDashMaterialProperty,
  PolylineGlowMaterialProperty, SceneTransforms, type CesiumWidget,
} from 'cesium';
import type { StormResponse } from '../api/contract.gen';
import { categoryColor } from '../api/model';

/** Storm layer altitude, m. Above the tallest exaggerated peak (Mt Apo ≈ 2,954 m × 16 ≈ 47 km). */
const STORM_H = 56_000;

export interface StormFrame {
  i: number; // latest backend frame at or before t
  lon: number; lat: number; // centre, moving smoothly between frames
  time: string; wind: number | null; category: string | null; pressure: number | null; outerKm: number | null;
}

/** Latest frame at or before t (hours since the first frame), with the centre placed between frames. */
export function frameAt(s: StormResponse, t: number): StormFrame {
  const h = s.hours;
  let i = 0;
  while (i < h.length - 1 && h[i + 1] <= t) i++;
  const j = Math.min(h.length - 1, i + 1);
  const f = j > i && h[j] > h[i] ? Math.max(0, Math.min(1, (t - h[i]) / (h[j] - h[i]))) : 0;
  return {
    i, lon: s.lon[i] + (s.lon[j] - s.lon[i]) * f, lat: s.lat[i] + (s.lat[j] - s.lat[i]) * f,
    time: s.time[i], wind: s.wind_kph[i], category: s.category[i], pressure: s.pressure_hpa[i], outerKm: s.outer_radius_km[i],
  };
}

export class StormLayer {
  private widget: CesiumWidget;
  private layer: HTMLElement;
  private entities: Entity[] = [];
  private storm: StormResponse | null = null;
  private par: number[][] = [];
  private t = 0;
  private tag: HTMLDivElement;
  private parTag: HTMLDivElement;
  private spin: boolean;
  private texture: HTMLCanvasElement | null = null;
  /** Screen rectangle of the storm tag [x, y, w, h], so region labels can avoid it. */
  tagRect: [number, number, number, number] | null = null;

  constructor(widget: CesiumWidget, labelLayer: HTMLElement, reducedMotion: boolean) {
    this.widget = widget;
    this.layer = labelLayer;
    this.spin = !reducedMotion;
    this.tag = document.createElement('div');
    this.tag.className = 'globe-storm';
    this.parTag = document.createElement('div');
    this.parTag.className = 'globe-par';
    this.parTag.textContent = 'Philippine Area of Responsibility';
  }

  get now() { return this.storm ? frameAt(this.storm, this.t) : null; }

  /** par = the PAR outline from the backend's storm index. */
  set(storm: StormResponse | null, par: number[][]) {
    this.clear();
    if (!storm || storm.hours.length < 2) return;
    this.storm = storm;
    this.par = par;
    this.t = storm.hours[0];
    const add = (e: Entity.ConstructorOptions) => this.entities.push(this.widget.entities.add(e));
    const at = (lon: number, lat: number) => Cartesian3.fromDegrees(lon, lat, STORM_H);
    const now = () => this.now!;
    const col = () => Color.fromCssColorString(categoryColor(now().category));

    // PAR: a quiet dashed frame, so the eye goes to the storm
    add({ polyline: { positions: par.map(([lo, la]) => at(lo, la)), width: 1.6, material: new PolylineDashMaterialProperty({ color: Color.WHITE.withAlpha(0.5), dashLength: 10 }) } });
    // the whole track: dashed
    add({ polyline: { positions: storm.lon.map((lo, i) => at(lo, storm.lat[i])), width: 2, material: new PolylineDashMaterialProperty({ color: Color.WHITE.withAlpha(0.8), dashLength: 12 }) } });
    // the track so far: glowing, in the colour of the current category
    add({
      polyline: {
        positions: new CallbackProperty(() => {
          const n = now();
          return [...storm.lon.slice(0, n.i + 1).map((lo, i) => at(lo, storm.lat[i])), at(n.lon, n.lat)];
        }, false),
        width: 9,
        material: new PolylineGlowMaterialProperty({ glowPower: 0.28, color: new CallbackProperty(col, false) }),
      },
    });

    // the backend's wind-field outlines for the current frame, moved with the gliding centre
    const ring = (key: 'outer' | 'kt50' | 'kt64') => () => {
      const n = now(), r = storm.rings[key][n.i];
      if (!r) return [];
      const dx = n.lon - storm.lon[n.i], dy = n.lat - storm.lat[n.i];
      return r.map(([lo, la]) => at(lo + dx, la + dy));
    };
    const outer = ring('outer');
    add({
      polygon: {
        show: new CallbackProperty(() => !!storm.rings.outer[now().i], false),
        hierarchy: new CallbackProperty(() => ({ positions: outer(), holes: [] }), false),
        height: STORM_H - 500,
        material: new ColorMaterialProperty(new CallbackProperty(() => col().withAlpha(0.14), false)),
      },
    });
    for (const [key, width, alpha] of [['outer', 2.2, 0.95], ['kt50', 1.8, 0.85], ['kt64', 1.6, 0.85]] as const) {
      const pos = ring(key);
      add({
        polyline: {
          show: new CallbackProperty(() => !!storm.rings[key][now().i], false),
          positions: new CallbackProperty(pos, false),
          width,
          material: key === 'outer'
            ? new ColorMaterialProperty(new CallbackProperty(() => col().withAlpha(alpha), false))
            : new PolylineDashMaterialProperty({ color: new CallbackProperty(() => col().withAlpha(alpha), false), dashLength: key === 'kt50' ? 10 : 6 }),
        },
      });
    }

    // the vortex picture, scaled to the backend's outer radius (hidden when there is none)
    this.texture ??= vortexTexture();
    const cloudR = new CallbackProperty(() => Math.max(1, now().outerKm ?? 1) * 1000, false);
    add({
      position: new CallbackProperty(() => { const n = now(); return at(n.lon, n.lat); }, false) as unknown as Cartesian3,
      ellipse: {
        show: new CallbackProperty(() => now().outerKm != null, false),
        semiMajorAxis: cloudR, semiMinorAxis: cloudR, height: STORM_H,
        stRotation: new CallbackProperty(() => (this.spin ? (performance.now() / 1000) * 0.55 : 0) % (Math.PI * 2), false),
        material: new ImageMaterialProperty({ image: this.texture, transparent: true, color: Color.WHITE.withAlpha(0.8) }),
      },
    });
    // the centre itself, always visible
    add({
      position: new CallbackProperty(() => { const n = now(); return at(n.lon, n.lat); }, false) as unknown as Cartesian3,
      point: { pixelSize: 11, color: new CallbackProperty(col, false), outlineColor: Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
    });

    this.layer.appendChild(this.parTag);
    this.layer.appendChild(this.tag);
    this.updateTag();
  }

  setTime(t: number) {
    if (!this.storm) return;
    this.t = t;
    this.updateTag();
  }

  private updateTag() {
    const n = this.now;
    if (!n) return;
    this.tag.innerHTML = `<i style="background:${categoryColor(n.category)}"></i><b></b><span></span>`;
    this.tag.querySelector('b')!.textContent = n.category ?? 'No class';
    this.tag.querySelector('span')!.textContent = n.wind != null ? `${n.wind} km/h` : 'no wind data';
  }

  /** Called after each frame: keeps the HTML tags next to the centre and the PAR corner. */
  place() {
    if (!this.storm) return;
    const scene = this.widget.scene, cam = this.widget.camera.positionWC;
    const put = (el: HTMLElement, lon: number, lat: number, dy: number) => {
      const pos = Cartesian3.fromDegrees(lon, lat, STORM_H);
      const behind = Cartesian3.dot(Cartesian3.subtract(cam, pos, new Cartesian3()), pos) < 0;
      const s = behind ? undefined : SceneTransforms.worldToWindowCoordinates(scene, pos);
      el.style.visibility = s ? 'visible' : 'hidden';
      if (!s) return null;
      const r: [number, number, number, number] = [Math.round(s.x - el.offsetWidth / 2), Math.round(s.y + dy - el.offsetHeight), el.offsetWidth, el.offsetHeight];
      el.style.transform = `translate3d(${r[0]}px, ${r[1]}px, 0)`;
      return r;
    };
    const n = this.now!;
    this.tagRect = put(this.tag, n.lon, n.lat, -14);
    // the PAR label sits at the middle of its northern edge
    const north = Math.max(...this.par.map((p) => p[1]));
    const xs = this.par.filter((p) => p[1] === north).map((p) => p[0]);
    if (xs.length) put(this.parTag, (Math.min(...xs) + Math.max(...xs)) / 2, north, -6);
  }

  clear() {
    for (const e of this.entities) this.widget.entities.remove(e);
    this.entities = [];
    this.storm = null;
    this.tag.remove();
    this.parTag.remove();
    this.tagRect = null;
  }
}

/**
 * Draws the cloud vortex once: four logarithmic spiral bands, a bright eyewall and a clear eye,
 * fading out at the rim. Northern-hemisphere orientation (bands curl inward counter-clockwise).
 */
function vortexTexture(size = 512): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const c = size / 2;
  const hash = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c, dy = -(y - c) / c; // north up
      const r = Math.hypot(dx, dy);
      if (r >= 1) continue;
      const phi = Math.atan2(dy, dx);
      const band = 0.5 + 0.5 * Math.cos(4 * (phi + 2.3 * Math.log(r + 0.02)));
      const eye = smooth(0.045, 0.085, r);
      const wall = Math.exp(-(((r - 0.11) / 0.05) ** 2));
      const env = (1 - smooth(0.55, 1, r)) * eye;
      const grain = 0.85 + 0.3 * hash(x, y);
      const a = Math.min(1, (0.3 + 0.7 * band ** 1.4) * env * grain * (0.75 + 0.25 * (1 - r)) + wall * 0.9 * eye);
      const i = (y * size + x) * 4;
      img.data[i] = 240; img.data[i + 1] = 245; img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 200);
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
