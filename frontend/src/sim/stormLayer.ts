/**
 * Cyclone overlay for the Cesium landing map: the Philippine Area of Responsibility (PAR), a
 * SYNTHETIC scenario track (dashed ahead, glowing behind), its forecast cone, a rotating cloud
 * vortex and the damaging-wind ring.
 *
 * Everything storm-related floats at one altitude (STORM_H) above the exaggerated terrain, so it
 * reads as a separate "weather" layer and is never hidden by a ridge. The vortex texture is drawn
 * once on a canvas; only its rotation and position change per frame (cheap).
 *
 * Aesthetic-Usability Effect: smooth rotation, soft spiral bands and a glowing past track make the
 * scenario easy to follow. prefers-reduced-motion stops the spin.
 */
import {
  CallbackProperty, Cartesian3, Color, ColorMaterialProperty, Entity, ImageMaterialProperty, PolylineDashMaterialProperty,
  PolylineGlowMaterialProperty, SceneTransforms, type CesiumWidget,
} from 'cesium';
import type { TrackPoint } from '../data/cyclones';
import { interpolateTrack, windRadiusKm } from '../lib/geo';
import { conePolygon, radiusAt, sampleTrack, stormCategory, swathPolygon } from './track';

/** Storm layer altitude, m. Above the tallest exaggerated peak (Mt Apo ≈ 2,954 m × 16 ≈ 47 km). */
const STORM_H = 56_000;

/** PAR boundary (PAGASA): 25°N 120°E → 25°N 135°E → 5°N 135°E → 5°N 115°E → 15°N 115°E → 21°N 120°E. */
const PAR: [number, number][] = [[120, 25], [135, 25], [135, 5], [115, 5], [115, 15], [120, 21], [120, 25]];

/** Cloud-shield radius drawn for the vortex (km). Illustrative: scaled from the wind radius. */
const cloudRadiusKm = (wind: number) => windRadiusKm(Math.max(40, wind)) * 2.3;

export class StormLayer {
  private widget: CesiumWidget;
  private layer: HTMLElement;
  private entities: Entity[] = [];
  private track: TrackPoint[] = [];
  private samples: TrackPoint[] = [];
  private t = 0;
  private tag: HTMLDivElement;
  private parTag: HTMLDivElement;
  private spin: boolean;
  private texture: HTMLCanvasElement | null = null;
  private shadowTex: HTMLCanvasElement | null = null;
  /** Screen rectangle of the storm tag [x, y, w, h], so province labels can avoid it. */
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

  get active() { return this.track.length > 0; }
  get now() { return this.track.length ? interpolateTrack(this.track, this.t) : null; }

  /** band = 'cone' (hypothetical: forecast cone) or 'swath' (past storm: area its damaging winds swept). */
  set(track: TrackPoint[] | null, band: 'cone' | 'swath' = 'cone') {
    this.clear();
    if (!track?.length) return;
    this.track = track;
    this.samples = sampleTrack(track, 1);
    this.t = track[0].t;
    const add = (e: Entity.ConstructorOptions) => this.entities.push(this.widget.entities.add(e));
    const at = (lon: number, lat: number) => Cartesian3.fromDegrees(lon, lat, STORM_H);

    // PAR: a quiet dashed frame, so the eye goes to the storm
    add({ polyline: { positions: PAR.map(([lo, la]) => at(lo, la)), width: 1.6, material: new PolylineDashMaterialProperty({ color: Color.WHITE.withAlpha(0.5), dashLength: 10 }) } });

    // forecast cone (illustrative radius, see geo.coneRadiusKm)
    const cone = band === 'swath' ? swathPolygon(track) : conePolygon(track);
    add({ polygon: { hierarchy: cone.map(([lo, la]) => at(lo, la)), height: STORM_H, material: Color.WHITE.withAlpha(0.09) } });
    add({ polyline: { positions: [...cone, cone[0]].map(([lo, la]) => at(lo, la)), width: 1.2, material: Color.WHITE.withAlpha(0.32) } });

    // whole track ahead: dashed
    add({ polyline: { positions: this.samples.map((p) => at(p.lon, p.lat)), width: 2, material: new PolylineDashMaterialProperty({ color: Color.WHITE.withAlpha(0.8), dashLength: 12 }) } });
    // track so far: glowing, in the colour of the current category
    add({
      polyline: {
        positions: new CallbackProperty(() => {
          const done = this.samples.filter((p) => p.t <= this.t).map((p) => at(p.lon, p.lat));
          const n = this.now!;
          return [...done, at(n.lon, n.lat)];
        }, false),
        width: 9,
        material: new PolylineGlowMaterialProperty({
          glowPower: 0.28,
          color: new CallbackProperty(() => Color.fromCssColorString(stormCategory(this.now!.wind).color), false),
        }),
      },
    });

    // damaging-wind area: translucent fill + bright ring
    const centre = new CallbackProperty(() => { const n = this.now!; return at(n.lon, n.lat); }, false);
    const windR = new CallbackProperty(() => Math.max(1, radiusAt(this.now!)) * 1000, false); // 0 below storm force
    add({
      position: centre as unknown as Cartesian3,
      ellipse: {
        show: new CallbackProperty(() => radiusAt(this.now!) > 0, false),
        semiMajorAxis: windR, semiMinorAxis: windR, height: STORM_H - 500,
        material: new ColorMaterialProperty(new CallbackProperty(() => Color.fromCssColorString(stormCategory(this.now!.wind).color).withAlpha(0.16), false)),
      },
    });
    add({
      polyline: {
        show: new CallbackProperty(() => radiusAt(this.now!) > 0, false),
        positions: new CallbackProperty(() => this.ring(this.now!, Math.max(1, radiusAt(this.now!))), false),
        width: 2.2,
        material: new ColorMaterialProperty(new CallbackProperty(() => Color.fromCssColorString(stormCategory(this.now!.wind).color).withAlpha(0.95), false)),
      },
    });

    // the vortex: one texture, turned counter-clockwise (northern hemisphere)
    this.texture ??= vortexTexture();
    this.shadowTex ??= shadowTexture();
    const cloudR = new CallbackProperty(() => cloudRadiusKm(this.now!.wind) * 1000, false);
    // a soft shadow under the clouds: separates them from pale land and adds depth when tilted
    add({
      position: new CallbackProperty(() => { const n = this.now!; return Cartesian3.fromDegrees(n.lon + 0.25, n.lat - 0.3, STORM_H - 30_000); }, false) as unknown as Cartesian3,
      ellipse: {
        semiMajorAxis: cloudR, semiMinorAxis: cloudR, height: STORM_H - 30_000,
        material: new ImageMaterialProperty({ image: this.shadowTex, transparent: true }),
      },
    });
    add({
      position: centre as unknown as Cartesian3,
      ellipse: {
        semiMajorAxis: cloudR, semiMinorAxis: cloudR, height: STORM_H,
        stRotation: new CallbackProperty(() => (this.spin ? (performance.now() / 1000) * 0.55 : 0) % (Math.PI * 2), false),
        material: new ImageMaterialProperty({
          image: this.texture,
          transparent: true,
          color: new CallbackProperty(() => Color.WHITE.withAlpha(0.7 + 0.3 * Math.min(1, this.now!.wind / 200)), false),
        }),
      },
    });

    this.layer.appendChild(this.parTag);
    this.layer.appendChild(this.tag);
    this.updateTag();
  }

  setTime(t: number) {
    if (!this.track.length) return;
    this.t = t;
    this.updateTag();
  }

  private updateTag() {
    const n = this.now;
    if (!n) return;
    const c = stormCategory(n.wind);
    this.tag.innerHTML = `<i style="background:${c.color}"></i><b>${c.name}</b><span>${Math.round(n.wind)} km/h</span>`;
  }

  private ring(n: TrackPoint, rKm: number) {
    const pts: Cartesian3[] = [];
    const kx = 111.32 * Math.cos((n.lat * Math.PI) / 180);
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      pts.push(Cartesian3.fromDegrees(n.lon + (Math.cos(a) * rKm) / kx, n.lat + (Math.sin(a) * rKm) / 110.57, STORM_H));
    }
    return pts;
  }

  /** Called after each frame: keeps the HTML tags next to the eye and the PAR corner. */
  place() {
    if (!this.track.length) return;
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
    put(this.parTag, 127.5, 25, -6);
  }

  clear() {
    for (const e of this.entities) this.widget.entities.remove(e);
    this.entities = [];
    this.track = [];
    this.samples = [];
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
      // bands: constant phase along phi + k·ln r, so moving inward turns counter-clockwise
      const band = 0.5 + 0.5 * Math.cos(4 * (phi + 2.3 * Math.log(r + 0.02)));
      const eye = smooth(0.045, 0.085, r); // clear eye
      const wall = Math.exp(-(((r - 0.11) / 0.05) ** 2)); // bright eyewall
      const env = (1 - smooth(0.55, 1, r)) * eye; // fade to the rim
      const grain = 0.85 + 0.3 * hash(x, y);
      const a = Math.min(1, (0.3 + 0.7 * band ** 1.4) * env * grain * (0.75 + 0.25 * (1 - r)) + wall * 0.9 * eye);
      const i = (y * size + x) * 4;
      img.data[i] = 240; img.data[i + 1] = 245; img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(a * 250);
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Soft dark disc used as the vortex's shadow. */
function shadowTexture(size = 128): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(6, 12, 44, 0.42)');
  g.addColorStop(0.55, 'rgba(6, 12, 44, 0.28)');
  g.addColorStop(1, 'rgba(6, 12, 44, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return cv;
}
