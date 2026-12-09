/**
 * Cyclone overlay for the Cesium map, drawn from one storm file: a past storm (/api/storms/<sid>,
 * etl/s11_ui_storms.py) or a HYPOTHETICAL one (/api/simulation/<id>, or a custom storm), same shape.
 *
 * Layers, each switched on and off with setLayers() without rebuilding anything:
 * - trajectory: the track so far (glowing) and the whole track behind it
 * - projected path: the track ahead of the storm, with markers flowing along it in the direction of
 *   travel, a heading arrow (the next 12 h at the frame's heading_deg and speed_kph), the T+0/6/12/
 *   24/48/72 h positions of a simulated storm and its forecast cone
 * - intensity: the track coloured by class, segment by segment, so strengthening and weakening read
 *   along the path; the centre and the glow take the current class colour
 * - wind rings: the backend's wind-field outlines (outer, 50 kt, 64 kt) from `rings`
 * - wind speed / wind direction: a modelled wind field (fields.ts) from wind_kph, outer_radius_km,
 *   heading_deg and speed_kph: coloured speed bands, and arrows circulating counter-clockwise
 * - rainfall: SIMULATED storms only, from the scenario's rain profile; past storms have no rain data
 *
 * Nothing about a storm's track or intensity is computed here. Between two frames the centre glides
 * in a straight line so the animation is smooth; every value shown is the latest frame's, as given.
 * Everything floats at one altitude (STORM_H) above the exaggerated terrain, so it reads as a separate
 * "weather" layer. With reduced motion, the clouds do not spin and the markers and arrows stay still.
 */
import {
  CallbackProperty, Cartesian2, Cartesian3, Color, ColorMaterialProperty, Entity, HorizontalOrigin, ImageMaterialProperty, LabelStyle,
  PolylineArrowMaterialProperty, PolylineDashMaterialProperty, PolylineGlowMaterialProperty, SceneTransforms, VerticalOrigin, type CesiumWidget,
} from 'cesium';
import { categoryColor, type AnyStorm, type RainField } from '../api/model';
import { destination, rainExtent, rainTexture, vortex, windAt, windBand, windDirection, windTexture, type RainProfile, type WindVortex } from './fields';

/** Colour of a past storm's track drawn next to a hypothetical storm (distinct from every category colour). */
export const COMPARE_COLOR = '#b794ff';
/** Lead times marked on a simulated storm's track and on the timeline, hours after T0. */
export const LEAD_HOURS = [0, 6, 12, 24, 48, 72] as const;

export interface StormLayers {
  trajectory: boolean; projected: boolean; intensity: boolean; rings: boolean;
  windSpeed: boolean; windDir: boolean; rain: boolean; regions: boolean;
}
export const DEFAULT_LAYERS: StormLayers = {
  trajectory: true, projected: true, intensity: true, rings: true, windSpeed: false, windDir: false, rain: true, regions: true,
};

/** Storm layer altitude, m. Above the tallest exaggerated peak (Mt Apo ≈ 2,954 m × 16 ≈ 47 km). */
const STORM_H = 56_000;
/** Height of the points of a custom storm being plotted; the map picks clicks at this height too. */
export const DRAFT_H = STORM_H + 2000;

export interface StormFrame {
  i: number; // latest frame at or before t
  lon: number; lat: number; // centre, moving smoothly between frames
  time: string; wind: number | null; category: string | null; pressure: number | null; outerKm: number | null;
  heading: number | null; speed: number | null;
}

/** Latest frame at or before t (hours since the first frame), with the centre placed between frames. */
export function frameAt(s: AnyStorm, t: number): StormFrame {
  const h = s.hours;
  let i = 0;
  while (i < h.length - 1 && h[i + 1] <= t) i++;
  const j = Math.min(h.length - 1, i + 1);
  const f = j > i && h[j] > h[i] ? Math.max(0, Math.min(1, (t - h[i]) / (h[j] - h[i]))) : 0;
  return {
    i, lon: s.lon[i] + (s.lon[j] - s.lon[i]) * f, lat: s.lat[i] + (s.lat[j] - s.lat[i]) * f,
    time: s.time[i], wind: s.wind_kph[i], category: s.category[i], pressure: s.pressure_hpa[i], outerKm: s.outer_radius_km[i],
    heading: s.heading_deg[i], speed: s.speed_kph[i],
  };
}

/** Centre position at any time t, between frames (for markers along the track). */
function positionAt(s: AnyStorm, t: number): [number, number] | null {
  const h = s.hours;
  if (t < h[0] || t > h[h.length - 1]) return null;
  const n = frameAt(s, t);
  return [n.lon, n.lat];
}

/** Intensity trend at frame i: change in wind over the next 6 h (km/h), or null without data. */
export function trendAt(s: AnyStorm, i: number): number | null {
  const w0 = s.wind_kph[i];
  let j = i;
  while (j < s.hours.length - 1 && s.hours[j] < s.hours[i] + 6) j++;
  const w1 = s.wind_kph[j];
  return w0 == null || w1 == null || j === i ? null : w1 - w0;
}

export class StormLayer {
  private widget: CesiumWidget;
  private layer: HTMLElement;
  private entities: Entity[] = [];
  private storm: AnyStorm | null = null;
  private rain: RainField | null = null;
  private overlay: Entity[] = []; // forecast cone and comparison track: kept across storm changes
  private draft: Entity[] = [];   // points of a custom storm being plotted
  private draftPts: [number, number][] = [];
  private cursor: Entity[] = [];  // where the next point would go, under the pointer
  private stroke: Entity | null = null;  // a course being drawn freehand
  private strokePts: Cartesian3[] = [];
  private compareTag: HTMLDivElement;
  private compareEnd: [number, number] | null = null;
  private par: number[][] = [];
  private t = 0;
  private tag: HTMLDivElement;
  private parTag: HTMLDivElement;
  private motion: boolean;
  private texture: HTMLCanvasElement | null = null;
  private layers: StormLayers = { ...DEFAULT_LAYERS };
  /** Screen rectangle of the storm tag [x, y, w, h], so region labels can avoid it. */
  tagRect: [number, number, number, number] | null = null;

  constructor(widget: CesiumWidget, labelLayer: HTMLElement, reducedMotion: boolean) {
    this.widget = widget;
    this.layer = labelLayer;
    this.motion = !reducedMotion;
    this.tag = document.createElement('div');
    this.tag.className = 'globe-storm';
    this.parTag = document.createElement('div');
    this.parTag.className = 'globe-par';
    this.parTag.textContent = 'Philippine Area of Responsibility';
    this.compareTag = document.createElement('div');
    this.compareTag.className = 'globe-storm globe-storm--compare';
  }

  get now() { return this.storm ? frameAt(this.storm, this.t) : null; }

  setLayers(l: StormLayers) {
    this.layers = { ...l };
    this.updateTag();
    this.widget.scene.requestRender();
  }

  /** Wind field at the current moment (modelled from the frame's values), or null below gale force. */
  private vortexNow(): WindVortex | null {
    const n = this.now, s = this.storm;
    return n && s ? vortex(n.wind, n.lat, n.outerKm, s.outer_threshold_kt ?? null, n.heading, n.speed) : null;
  }

  private rainNow(): RainProfile | null {
    const n = this.now, r = this.rain;
    if (!n || !r || r.peak_mm_h[n.i] == null) return null;
    return { center: r.center_mm_h[n.i], peak: r.peak_mm_h[n.i], rm: r.peak_radius_km[n.i], re: r.efold_km[n.i], heading: n.heading ?? 270 };
  }

  /**
   * par = the PAR outline from the backend's storm index. rain = the simulated rain profile (never
   * for a past storm). t0 = hours from the first frame to the advisory (simulated storms), for the
   * T+ markers; null for past storms.
   */
  set(storm: AnyStorm | null, par: number[][], rain: RainField | null = null, t0: number | null = null) {
    this.clear();
    if (!storm || storm.hours.length < 2) return;
    this.storm = storm;
    this.rain = storm.size_source === 'SIM' ? rain : null; // rainfall only ever comes with a simulated storm
    this.par = par;
    this.t = storm.hours[0];
    const add = (e: Entity.ConstructorOptions) => this.entities.push(this.widget.entities.add(e));
    const at = (lon: number, lat: number, dh = 0) => Cartesian3.fromDegrees(lon, lat, STORM_H + dh);
    const now = () => this.now!;
    const show = (f: () => boolean) => new CallbackProperty(f, false);
    const col = () => (this.layers.intensity ? Color.fromCssColorString(categoryColor(now().category)) : Color.WHITE);
    const end = storm.hours[storm.hours.length - 1];

    // PAR: a quiet dashed frame, so the eye goes to the storm
    add({ polyline: { positions: par.map(([lo, la]) => at(lo, la)), width: 1.6, material: new PolylineDashMaterialProperty({ color: Color.WHITE.withAlpha(0.5), dashLength: 10 }) } });

    // trajectory: the whole track, plain (dashed) or coloured by class (intensity)
    add({ polyline: { show: show(() => this.layers.trajectory && !this.layers.intensity), positions: storm.lon.map((lo, i) => at(lo, storm.lat[i])), width: 2, material: new PolylineDashMaterialProperty({ color: Color.WHITE.withAlpha(0.7), dashLength: 12 }) } });
    for (let a = 0; a < storm.hours.length - 1;) {
      let b = a + 1;
      while (b < storm.hours.length - 1 && storm.category[b] === storm.category[a]) b++;
      const c = Color.fromCssColorString(categoryColor(storm.category[a]));
      const pos = storm.lon.slice(a, b + 1).map((lo, k) => at(lo, storm.lat[a + k], -200));
      add({ polyline: { show: show(() => this.layers.intensity && (this.layers.trajectory || this.layers.projected)), positions: pos, width: 4, material: new ColorMaterialProperty(c.withAlpha(0.75)) } });
      a = b;
    }
    // the track so far: glowing
    add({
      polyline: {
        show: show(() => this.layers.trajectory),
        positions: new CallbackProperty(() => {
          const n = now();
          return [...storm.lon.slice(0, n.i + 1).map((lo, i) => at(lo, storm.lat[i])), at(n.lon, n.lat)];
        }, false),
        width: 9,
        material: new PolylineGlowMaterialProperty({ glowPower: 0.28, color: new CallbackProperty(col, false) }),
      },
    });

    // projected path: the track ahead, flowing markers and the heading arrow
    add({
      polyline: {
        show: show(() => this.layers.projected),
        positions: new CallbackProperty(() => {
          const n = now();
          return [at(n.lon, n.lat, 300), ...storm.lon.slice(n.i + 1).map((lo, k) => at(lo, storm.lat[n.i + 1 + k], 300))];
        }, false),
        width: 2.6,
        material: new PolylineDashMaterialProperty({ color: Color.WHITE.withAlpha(0.95), gapColor: Color.BLACK.withAlpha(0.25), dashLength: 16 }),
      },
    });
    const FLOW = 8, STEP_H = 3;
    for (let k = 0; k < FLOW; k++) {
      const pos = () => {
        const phase = this.motion ? ((performance.now() / 1000) * 0.6) % 1 : 0.5;
        return positionAt(storm, this.t + (k + phase) * STEP_H);
      };
      add({
        position: new CallbackProperty(() => { const p = pos(); return p ? at(p[0], p[1], 400) : at(0, 0, -1e7); }, false) as unknown as Cartesian3,
        point: {
          show: show(() => this.layers.projected && pos() != null && this.t + (k + 1) * STEP_H <= end),
          pixelSize: 6 - k * 0.4, color: Color.WHITE.withAlpha(0.95 - k * 0.09), outlineColor: Color.BLACK.withAlpha(0.35), outlineWidth: 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }
    const arrowEnd = () => {
      const n = now();
      return n.heading == null || n.speed == null ? null : destination(n.lon, n.lat, n.heading, Math.max(60, n.speed * 12));
    };
    add({
      polyline: {
        show: show(() => this.layers.projected && arrowEnd() != null),
        positions: new CallbackProperty(() => { const n = now(), e = arrowEnd() ?? [n.lon, n.lat]; return [at(n.lon, n.lat, 800), at(e[0], e[1], 800)]; }, false),
        width: 14,
        material: new PolylineArrowMaterialProperty(Color.fromCssColorString('#ffe08a')),
      },
    });
    // T+ positions of a simulated storm
    if (t0 != null) {
      for (const h of LEAD_HOURS) {
        const p = positionAt(storm, t0 + h);
        if (!p) continue;
        add({
          position: at(p[0], p[1], 500),
          point: { show: show(() => this.layers.projected), pixelSize: 7, color: Color.fromCssColorString('#0f1b2d'), outlineColor: Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
          label: {
            show: show(() => this.layers.projected), text: h === 0 ? 'T0' : `T+${h}`, font: '600 12px Inter, system-ui, sans-serif',
            fillColor: Color.WHITE, outlineColor: Color.fromCssColorString('#0f1b2d'), outlineWidth: 3, style: LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cartesian2(0, -12), verticalOrigin: VerticalOrigin.BOTTOM, horizontalOrigin: HorizontalOrigin.CENTER,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
      }
    }

    // wind speed: modelled speed bands
    const vNow = () => this.vortexNow();
    add({
      position: new CallbackProperty(() => { const n = now(); return at(n.lon, n.lat, -1000); }, false) as unknown as Cartesian3,
      ellipse: {
        show: show(() => this.layers.windSpeed && vNow() != null),
        semiMajorAxis: new CallbackProperty(() => (vNow()?.ext ?? 1) * 1000, false), semiMinorAxis: new CallbackProperty(() => (vNow()?.ext ?? 1) * 1000, false),
        height: STORM_H - 1000,
        material: new ImageMaterialProperty({ image: new CallbackProperty(() => { const v = vNow(); return v ? windTexture(v) : blank(); }, false), transparent: true }),
      },
    });
    // rainfall: simulated rain-rate bands
    const rNow = () => this.rainNow();
    add({
      position: new CallbackProperty(() => { const n = now(); return at(n.lon, n.lat, -700); }, false) as unknown as Cartesian3,
      ellipse: {
        show: show(() => this.layers.rain && rNow() != null && rainExtent(rNow()!) > 0),
        semiMajorAxis: new CallbackProperty(() => Math.max(1, rainExtent(rNow() ?? { center: 0, peak: 0, rm: 1, re: 1, heading: 0 })) * 1000, false),
        semiMinorAxis: new CallbackProperty(() => Math.max(1, rainExtent(rNow() ?? { center: 0, peak: 0, rm: 1, re: 1, heading: 0 })) * 1000, false),
        height: STORM_H - 700,
        material: new ImageMaterialProperty({ image: new CallbackProperty(() => { const r = rNow(); return r ? rainTexture(r, rainExtent(r)) : blank(); }, false), transparent: true }),
      },
    });
    // wind direction: arrows circulating counter-clockwise with inflow, coloured by modelled speed
    const RINGS = [[0.3, 10], [0.55, 14], [0.85, 18]] as const;
    for (const [frac, count] of RINGS) {
      for (let k = 0; k < count; k++) {
        const arrow = () => {
          const v = vNow();
          if (!v) return null;
          const n = now(), r = Math.max(v.rm * 1.2, frac * Math.min(v.ext, 520));
          const spin = this.motion ? (performance.now() / 1000) * (8 * (v.vmax / 150)) * (v.rm / r) ** 0.4 : 0;
          const b = ((k / count) * 360 + (frac * 97) - spin + 3600) % 360; // counter-clockwise drift
          const s = windAt(v, r, b);
          if (s < 39) return null;
          const p0 = destination(n.lon, n.lat, b, r);
          const p1 = destination(p0[0], p0[1], windDirection(b), Math.min(90, 18 + s * 0.28));
          return { p0, p1, s };
        };
        add({
          polyline: {
            show: show(() => this.layers.windDir && arrow() != null),
            positions: new CallbackProperty(() => { const a = arrow(); return a ? [at(a.p0[0], a.p0[1], 1200), at(a.p1[0], a.p1[1], 1200)] : [at(0, 0), at(0, 0)]; }, false),
            width: 9,
            material: new PolylineArrowMaterialProperty(new CallbackProperty(() => {
              const a = arrow();
              return Color.fromCssColorString(a ? windBand(a.s)?.color ?? '#ffffff' : '#ffffff').brighten(0.25, new Color());
            }, false)),
          },
        });
      }
    }

    // wind rings: the backend's wind-field outlines for the current frame, moved with the gliding centre
    const ring = (key: 'outer' | 'kt50' | 'kt64') => () => {
      const n = now(), r = storm.rings[key][n.i];
      if (!r) return [];
      const dx = n.lon - storm.lon[n.i], dy = n.lat - storm.lat[n.i];
      return r.map(([lo, la]) => at(lo + dx, la + dy));
    };
    const outer = ring('outer');
    add({
      polygon: {
        show: show(() => this.layers.rings && !this.layers.windSpeed && !!storm.rings.outer[now().i]),
        hierarchy: new CallbackProperty(() => ({ positions: outer(), holes: [] }), false),
        height: STORM_H - 500,
        material: new ColorMaterialProperty(new CallbackProperty(() => col().withAlpha(0.14), false)),
      },
    });
    for (const [key, width, alpha] of [['outer', 2.2, 0.95], ['kt50', 1.8, 0.85], ['kt64', 1.6, 0.85]] as const) {
      const pos = ring(key);
      add({
        polyline: {
          show: show(() => this.layers.rings && !!storm.rings[key][now().i]),
          positions: new CallbackProperty(pos, false),
          width,
          material: key === 'outer'
            ? new ColorMaterialProperty(new CallbackProperty(() => col().withAlpha(alpha), false))
            : new PolylineDashMaterialProperty({ color: new CallbackProperty(() => col().withAlpha(alpha), false), dashLength: key === 'kt50' ? 10 : 6 }),
        },
      });
    }

    // the cloud picture, scaled to the backend's outer radius; it steps aside for the wind and rain fields
    this.texture ??= vortexTexture();
    const cloudR = new CallbackProperty(() => Math.max(1, now().outerKm ?? 1) * 1000, false);
    add({
      position: new CallbackProperty(() => { const n = now(); return at(n.lon, n.lat); }, false) as unknown as Cartesian3,
      ellipse: {
        show: show(() => now().outerKm != null && !this.layers.windSpeed && !(this.layers.rain && this.rain)),
        semiMajorAxis: cloudR, semiMinorAxis: cloudR, height: STORM_H,
        stRotation: new CallbackProperty(() => (this.motion ? (performance.now() / 1000) * 0.55 : 0) % (Math.PI * 2), false),
        material: new ImageMaterialProperty({ image: this.texture, transparent: true, color: Color.WHITE.withAlpha(0.8) }),
      },
    });
    // the centre itself, always visible; its size follows the wind
    add({
      position: new CallbackProperty(() => { const n = now(); return at(n.lon, n.lat, 1500); }, false) as unknown as Cartesian3,
      point: {
        pixelSize: new CallbackProperty(() => (this.layers.intensity ? 9 + Math.min(8, (now().wind ?? 0) / 35) : 11), false),
        color: new CallbackProperty(col, false), outlineColor: Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });

    this.layer.appendChild(this.parTag);
    this.layer.appendChild(this.tag);
    this.updateTag();
  }

  /**
   * Overlays for a HYPOTHETICAL storm: its forecast cone (where the centre may go, lead-time
   * dependent; shown with the projected path) and, optionally, one past storm's track to compare
   * with. Both sit just under the storm layer and are cleared with clearOverlay() or a new call.
   */
  setOverlay(cone: number[][] | null, compare: { lon: number[]; lat: number[]; label: string } | null) {
    this.clearOverlay();
    const at = (lon: number, lat: number, dh = 0) => Cartesian3.fromDegrees(lon, lat, STORM_H - 1500 + dh);
    const add = (e: Entity.ConstructorOptions) => this.overlay.push(this.widget.entities.add(e));
    const show = new CallbackProperty(() => this.layers.projected, false);
    if (cone && cone.length > 3) {
      add({ polygon: { show, hierarchy: { positions: cone.map(([lo, la]) => at(lo, la)), holes: [] }, height: STORM_H - 1500, material: Color.WHITE.withAlpha(0.13) } });
      add({ polyline: { show, positions: cone.map(([lo, la]) => at(lo, la, 200)), width: 1.8, material: new PolylineDashMaterialProperty({ color: Color.WHITE.withAlpha(0.75), dashLength: 8 }) } });
    }
    if (compare && compare.lon.length > 1) {
      const col = Color.fromCssColorString(COMPARE_COLOR);
      add({ polyline: { positions: compare.lon.map((lo, i) => at(lo, compare.lat[i], 600)), width: 3, material: new PolylineDashMaterialProperty({ color: col, gapColor: col.withAlpha(0.25), dashLength: 14 }) } });
      for (const i of [0, compare.lon.length - 1]) {
        add({ position: at(compare.lon[i], compare.lat[i], 600), point: { pixelSize: 7, color: col, outlineColor: Color.WHITE, outlineWidth: 1.5, disableDepthTestDistance: Number.POSITIVE_INFINITY } });
      }
      // the label sits where the past track is nearest the Philippines' centre, so it is on screen
      let best = 0, bd = Infinity;
      compare.lon.forEach((lo, i) => { const d = (lo - 122) ** 2 + (compare.lat[i] - 12.5) ** 2; if (d < bd) { bd = d; best = i; } });
      this.compareEnd = [compare.lon[best], compare.lat[best]];
      this.compareTag.innerHTML = '<i></i><b></b><span>past track</span>';
      this.compareTag.querySelector('b')!.textContent = compare.label;
      this.layer.appendChild(this.compareTag);
    }
  }

  clearOverlay() {
    for (const e of this.overlay) this.widget.entities.remove(e);
    this.overlay = [];
    this.compareEnd = null;
    this.compareTag.remove();
  }

  /** Numbered points of a custom storm being plotted, joined in order. */
  /** Preview of the next plotted point under the pointer, joined to the last point; null hides it. */
  setCursor(p: [number, number] | null) {
    for (const e of this.cursor) this.widget.entities.remove(e);
    this.cursor = [];
    if (!p) return;
    const at = (lon: number, lat: number) => Cartesian3.fromDegrees(lon, lat, DRAFT_H);
    const last = this.draftPts[this.draftPts.length - 1];
    if (last) this.cursor.push(this.widget.entities.add({ polyline: { positions: [at(...last), at(...p)], width: 1.5, material: new PolylineDashMaterialProperty({ color: Color.fromCssColorString('#ffe08a').withAlpha(0.6), dashLength: 6 }) } }));
    this.cursor.push(this.widget.entities.add({
      position: at(...p),
      point: { pixelSize: 14, color: Color.fromCssColorString('#ffe08a').withAlpha(0.35), outlineColor: Color.fromCssColorString('#ffe08a'), outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
    }));
  }

  /** The course being drawn freehand (null when the stroke ends). */
  setStroke(path: [number, number][] | null) {
    if (!path || path.length < 2) {
      if (this.stroke) this.widget.entities.remove(this.stroke);
      this.stroke = null; this.strokePts = [];
      return;
    }
    this.strokePts = path.map(([x, y]) => Cartesian3.fromDegrees(x, y, DRAFT_H));
    if (!this.stroke) this.stroke = this.widget.entities.add({ polyline: { positions: new CallbackProperty(() => this.strokePts, false), width: 3, material: Color.fromCssColorString('#ffe08a').withAlpha(0.85) } });
  }

  /** The plotted points (lon, lat), for grabbing one with the pointer. */
  get draftPoints() { return this.draftPts; }

  setDraft(points: [number, number][]) {
    for (const e of this.draft) this.widget.entities.remove(e);
    this.draft = [];
    this.draftPts = points;
    const at = (lon: number, lat: number) => Cartesian3.fromDegrees(lon, lat, DRAFT_H);
    const add = (e: Entity.ConstructorOptions) => this.draft.push(this.widget.entities.add(e));
    if (points.length > 1) add({ polyline: { positions: points.map(([x, y]) => at(x, y)), width: 1.5, material: new PolylineDashMaterialProperty({ color: Color.fromCssColorString('#ffe08a'), dashLength: 6 }) } });
    points.forEach(([x, y], i) => add({
      position: at(x, y),
      point: { pixelSize: 16, color: Color.fromCssColorString('#ffe08a'), outlineColor: Color.fromCssColorString('#0f1b2d'), outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
      label: { text: String(i + 1), font: '700 11px Inter, system-ui, sans-serif', fillColor: Color.fromCssColorString('#0f1b2d'), horizontalOrigin: HorizontalOrigin.CENTER, verticalOrigin: VerticalOrigin.CENTER, disableDepthTestDistance: Number.POSITIVE_INFINITY },
    }));
  }

  setTime(t: number) {
    if (!this.storm) return;
    this.t = t;
    this.updateTag();
  }

  private updateTag() {
    const n = this.now, s = this.storm;
    if (!n || !s) return;
    const tr = this.layers.intensity ? trendAt(s, n.i) : null;
    const arrow = tr == null ? '' : tr >= 5 ? ' ▲' : tr <= -5 ? ' ▼' : '';
    this.tag.innerHTML = `<i style="background:${categoryColor(n.category)}"></i><b></b><span></span>`;
    this.tag.querySelector('b')!.textContent = (n.category ?? 'No class') + arrow;
    this.tag.querySelector('span')!.textContent = n.wind != null ? `${n.wind} km/h` : 'no wind data';
    this.tag.title = tr == null ? '' : tr >= 5 ? 'Strengthening over the next 6 h' : tr <= -5 ? 'Weakening over the next 6 h' : '';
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
    if (this.compareEnd) put(this.compareTag, this.compareEnd[0], this.compareEnd[1], -10);
    // the PAR label sits at the middle of its northern edge
    const north = Math.max(...this.par.map((p) => p[1]));
    const xs = this.par.filter((p) => p[1] === north).map((p) => p[0]);
    if (xs.length) put(this.parTag, (Math.min(...xs) + Math.max(...xs)) / 2, north, -6);
  }

  clear() {
    this.clearOverlay();
    for (const e of this.entities) this.widget.entities.remove(e);
    this.entities = [];
    this.storm = null;
    this.rain = null;
    this.tag.remove();
    this.parTag.remove();
    this.tagRect = null;
  }

  dispose() {
    this.clear();
    this.setDraft([]);
    this.setCursor(null);
    this.setStroke(null);
  }
}

let blankCanvas: HTMLCanvasElement | null = null;
function blank() {
  if (!blankCanvas) { blankCanvas = document.createElement('canvas'); blankCanvas.width = blankCanvas.height = 1; }
  return blankCanvas;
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
