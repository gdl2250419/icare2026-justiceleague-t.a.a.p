/**
 * CesiumJS map for the landing page: a real 3D globe with offline topography.
 *
 * Everything runs offline. No Cesium ion token, no streamed imagery:
 * - Terrain: CustomHeightmapTerrainProvider fed from the bundled elevation tiles (terrain.ts),
 *   with vertical exaggeration so the relief reads at national scale.
 * - Topography: shaded relief, anti-aliased coastline and contour lines (200 m, index every
 *   1,000 m), painted per tile at the zoom the camera needs (topoTiles.ts), so it stays sharp.
 * - Region poverty lens: hovering or clicking anywhere on land picks the nearest province
 *   (province centres; the repo has no official boundaries) and tints its whole region red→green.
 * - Labels are HTML, not WebGL text: crisp at any pixel density, in the app's typeface, and
 *   decluttered so they never overlap.
 * - Rendering at the device's pixel ratio (capped at 2) with FXAA, so edges are not soft.
 *
 * Jakob's Law: the camera is set up like Google Maps / Google Earth. Left-drag moves the map,
 * scroll zooms toward the cursor, right-drag (or Ctrl/Shift+drag) tilts and turns.
 *
 * Exposes the same small API as MapScene (flyTo, setFocusRing, setLockedRegion, zoomBy,
 * resetView, dispose and the on* callbacks), so the landing page can fall back to the three.js
 * map if Cesium cannot start.
 */
import './cesiumBase';
import {
  BoundingSphere, CameraEventType, Cartesian2, Cartesian3, Cartographic, CesiumWidget, Color, ConstantProperty,
  CustomHeightmapTerrainProvider, Entity, HeadingPitchRange, HeightReference, ImageryLayer, KeyboardEventModifier,
  Math as CMath, NearFarScalar, PolylineDashMaterialProperty, ScreenSpaceEventHandler, ScreenSpaceEventType, SceneTransforms,
} from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import type { Feature, MultiPolygon } from 'geojson';
import type { Province } from '../data/model';
import { povertyColor } from '../lib/scales';
import { loadHeightfield, type Heightfield } from './terrain';
import { DEEP_SEA, DEG_M, FieldSource, paintContours, paintedImagery, paintRelief, regionPainter } from './topoTiles';
import { StormLayer } from './stormLayer';
import type { TrackPoint } from '../data/cyclones';

/** Extent of the bundled elevation tiles (z7, x 105–109, y 56–62), slightly inset. */
const DATA = { west: 115.4, east: 129.3, south: 2.9, north: 22.4 };
/** Vertical exaggeration. Mt Apo (2,954 m) rises ~47 km on screen: clear ridges and valleys at country scale. */
export const EXAGGERATION = 16;

export class CesiumMap {
  private widget: CesiumWidget;
  private provinces: Province[];
  private hf: Heightfield | null = null;
  private fields: FieldSource | null = null;
  private outline: Feature<MultiPolygon>;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private handler: ScreenSpaceEventHandler;
  private pins = new Map<string, Entity>();
  private focus?: Entity;
  private focusId: string | null = null;
  private contours?: ImageryLayer;
  private relief?: ImageryLayer;
  private tip: HTMLDivElement;
  private savedView: { position: Cartesian3; direction: Cartesian3; up: Cartesian3 } | null = null;
  private regionLayers = new Map<string, ImageryLayer>();
  private shownRegionLayer: ImageryLayer | null = null;
  private hoverRegion: string | null = null;
  /** Province under the pointer: its callout is placed first, and its own pill is hidden. */
  private hoverProvince: Province | null = null;
  private tipW = 0;
  private tipH = 0;
  private lockedRegion: string | null = null;
  private pendingMove: Cartesian2 | null = null;
  private labelLayer: HTMLDivElement;
  private labels = new Map<string, { el: HTMLDivElement; pos: Cartesian3; w: number; h: number }>();
  private removePostRender: () => void;
  private raf = 0;
  private disposed = false;
  private storm: StormLayer;
  /** Provinces inside the damaging-wind ring right now, and the few whose names are shown. */
  private stormHits = new Set<string>();
  private stormLabels: string[] = [];

  onHover?: (p: Province | null) => void;
  onSelect?: (p: Province | null) => void;
  onContextLost?: () => void;
  onUserMove?: () => void;
  onTerrain?: (state: 'terrain' | 'flat') => void;

  constructor(host: HTMLElement, outline: Feature<MultiPolygon>, provinces: Province[], creditContainer?: HTMLElement) {
    this.provinces = provinces;
    this.outline = outline;
    const capable = (navigator.hardwareConcurrency ?? 8) > 4;
    this.widget = new CesiumWidget(host, {
      baseLayer: false, // no streamed imagery: we paint our own topography
      skyBox: false,
      skyAtmosphere: false,
      creditContainer,
      msaaSamples: capable ? 4 : 1,
      // sharp on high-DPI screens; weaker laptops keep the browser's recommended (cheaper) resolution
      useBrowserRecommendedResolution: !capable,
    });
    if (capable) this.widget.resolutionScale = Math.min(1, 2 / (window.devicePixelRatio || 1));
    const scene = this.widget.scene;
    scene.backgroundColor = Color.fromCssColorString(DEEP_SEA);
    scene.globe.baseColor = Color.fromCssColorString(DEEP_SEA);
    scene.globe.showGroundAtmosphere = false;
    scene.globe.enableLighting = false;
    scene.globe.maximumScreenSpaceError = 1.5; // finer terrain and imagery tiles
    scene.fog.enabled = false;
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
    scene.verticalExaggeration = EXAGGERATION;
    scene.globe.depthTestAgainstTerrain = false;
    scene.postProcessStages.fxaa.enabled = true;

    // Jakob's Law: Google-Maps-style gestures
    const ctl = scene.screenSpaceCameraController;
    ctl.rotateEventTypes = CameraEventType.LEFT_DRAG; // in 3D, "rotate" drags the globe = pans the map
    ctl.zoomEventTypes = [CameraEventType.WHEEL, CameraEventType.PINCH];
    ctl.tiltEventTypes = [
      CameraEventType.RIGHT_DRAG, CameraEventType.MIDDLE_DRAG, CameraEventType.PINCH,
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.CTRL },
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.SHIFT },
    ];
    ctl.minimumZoomDistance = 20_000;
    ctl.maximumZoomDistance = 9_000_000;

    const canvas = this.widget.canvas;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Interactive 3D globe. Drag to move, right-drag to tilt, scroll to zoom, arrow keys to move.');
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onContextLost?.(); });
    // grabbing the map always wins over an automatic flight
    const userMove = () => { this.widget.camera.cancelFlight(); this.onUserMove?.(); };
    canvas.addEventListener('pointerdown', userMove);
    canvas.addEventListener('wheel', userMove, { passive: true });
    canvas.addEventListener('keydown', this.onKey);

    this.handler = new ScreenSpaceEventHandler(canvas);
    this.handler.setInputAction((m: { endPosition: Cartesian2 }) => {
      // Doherty Threshold: the hover is resolved on the next animation frame (≈16 ms)
      this.pendingMove = Cartesian2.clone(m.endPosition);
    }, ScreenSpaceEventType.MOUSE_MOVE);
    this.handler.setInputAction((c: { position: Cartesian2 }) => this.click(c.position), ScreenSpaceEventType.LEFT_CLICK);
    canvas.addEventListener('pointerleave', () => { this.pendingMove = null; this.setHover(null); });

    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'globe-labels';
    this.tip = document.createElement('div');
    this.tip.className = 'globe-tip';
    this.labelLayer.appendChild(this.tip);
    this.labelLayer.setAttribute('aria-hidden', 'true'); // the same facts are in the legend, tour card and drawer
    host.appendChild(this.labelLayer);
    this.storm = new StormLayer(this.widget, this.labelLayer, this.reducedMotion);
    this.removePostRender = scene.postRender.addEventListener(() => { this.storm.place(); this.placeLabels(); });

    this.buildPins();
    this.resetView(true);
    this.tick();
    this.loadTopography();
    if (import.meta.env.DEV) (window as unknown as { __cesiumMap?: CesiumMap }).__cesiumMap = this; // dev-only debugging handle
  }

  /* ---------------- terrain + topography ---------------- */
  private async loadTopography() {
    try {
      const raw = await loadHeightfield();
      if (this.disposed) return;
      // The coarse elevation tiles have striping artefacts at sea that read as low land.
      // A land mask from the Natural Earth coastline (dilated ~4 km so small islands survive) removes them.
      const isLand = landMask(this.outline);
      this.fields = new FieldSource(raw, isLand, DATA);
      const fields = this.fields;
      const hf: Heightfield = { sample: (lon, lat) => fields.height(lon, lat) };
      this.hf = hf;
      const N = 32;
      this.widget.terrainProvider = new CustomHeightmapTerrainProvider({
        width: N, height: N,
        credit: 'Elevation: AWS Terrain Tiles (SRTM, GMTED2010, ETOPO1)',
        callback: (x, y, level) => {
          const r = this.widget.terrainProvider.tilingScheme.tileXYToRectangle(x, y, level);
          const w = CMath.toDegrees(r.west), e = CMath.toDegrees(r.east), s = CMath.toDegrees(r.south), n = CMath.toDegrees(r.north);
          const out = new Float32Array(N * N);
          if (e < DATA.west || w > DATA.east || n < DATA.south || s > DATA.north) return out;
          for (let i = 0; i < N; i++) {
            const lat = n - ((n - s) * i) / (N - 1);
            for (let j = 0; j < N; j++) {
              const lon = w + ((e - w) * j) / (N - 1);
              out[i * N + j] = inside(lon, lat) ? Math.max(0, hf.sample(lon, lat)) : 0; // flat sea surface
            }
          }
          return out;
        },
      });
      this.relief = new ImageryLayer(paintedImagery(fields, paintRelief, DATA));
      this.widget.imageryLayers.add(this.relief);
      this.contours = new ImageryLayer(paintedImagery(fields, paintContours, DATA));
      this.widget.imageryLayers.add(this.contours);
      for (const p of this.provinces) {
        if (p.lat == null || p.lon == null) continue;
        const l = this.labels.get(p.id);
        if (l) l.pos = Cartesian3.fromDegrees(p.lon, p.lat, Math.max(0, hf.sample(p.lon, p.lat)) * EXAGGERATION);
      }
      this.onTerrain?.('terrain');
      this.applyRegion();
    } catch (e) {
      console.warn('[CesiumMap] topography unavailable', e);
      this.onTerrain?.('flat');
    }
  }

  setContours(on: boolean) { if (this.contours) this.contours.show = on; }
  get contoursOn() { return this.contours?.show ?? true; }

  /* ---------------- pins + HTML labels ---------------- */
  private buildPins() {
    for (const p of this.provinces) {
      if (p.lat == null || p.lon == null) continue;
      const e = this.widget.entities.add({
        id: `p-${p.id}`,
        position: Cartesian3.fromDegrees(p.lon, p.lat),
        point: {
          pixelSize: 7, color: Color.WHITE, outlineColor: Color.fromCssColorString('#1f3590'), outlineWidth: 1.5,
          heightReference: HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY,
          scaleByDistance: new NearFarScalar(2e5, 1.5, 6e6, 0.75),
        },
      });
      (e as unknown as { province: Province }).province = p;
      this.pins.set(p.id, e);

      const el = document.createElement('div');
      el.className = 'globe-label';
      el.innerHTML = `<i style="background:${povertyColor(p.pPoverty)}"></i><span></span>${p.poverty2023 != null ? `<b>${p.poverty2023.toFixed(0)}%</b>` : ''}`;
      el.querySelector('span')!.textContent = p.name;
      this.labels.set(p.id, { el, pos: Cartesian3.fromDegrees(p.lon, p.lat), w: 0, h: 0 });
    }
  }

  /** Runs after every Cesium frame: positions the region's labels and hides any that would overlap. */
  private placeLabels = () => {
    const region = this.activeRegion;
    const scene = this.widget.scene, cam = this.widget.camera.positionWC;
    const ids = this.provinces.filter((p) => this.labels.has(p.id) && ((region && p.region === region) || this.stormLabels.includes(p.id)));
    // focus first (tour), then the poorest: the label that matters most wins a collision
    ids.sort((a, b) => (a.id === this.focusId ? -1 : b.id === this.focusId ? 1 : (b.poverty2023 ?? 0) - (a.poverty2023 ?? 0)));
    // the storm tag is placed first, so province names never cover it
    const placed: [number, number, number, number][] = this.storm?.tagRect ? [this.storm.tagRect] : [];
    const vw = this.labelLayer.clientWidth, vh = this.labelLayer.clientHeight;
    const tmp = new Cartesian2();
    // the hover callout goes next: anchored to the pin, inside the viewport; labels it would cover are hidden
    const hp = this.hoverProvince;
    const tipRect = hp ? this.placeTip(hp, vw, vh) : null;
    if (tipRect) placed.push(tipRect);
    this.labelLayer.classList.toggle('is-hovering', !!tipRect);
    const want = new Set<string>();
    for (const p of ids) {
      if (p.id === hp?.id) continue; // the callout already names it
      const l = this.labels.get(p.id)!;
      // hidden behind the globe?
      const toCam = Cartesian3.subtract(cam, l.pos, new Cartesian3());
      if (Cartesian3.dot(toCam, l.pos) < 0) continue;
      const s = SceneTransforms.worldToWindowCoordinates(scene, l.pos, tmp);
      if (!s) continue;
      if (!l.el.isConnected) { this.labelLayer.appendChild(l.el); l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
      const tries: [number, number][] = [[s.x - l.w / 2, s.y - l.h - 12], [s.x - l.w / 2, s.y + 12], [s.x + 12, s.y - l.h / 2], [s.x - l.w - 12, s.y - l.h / 2]];
      // keep labels fully on screen
      for (const t of tries) { t[0] = Math.max(4, Math.min(vw - l.w - 4, t[0])); t[1] = Math.max(4, Math.min(vh - l.h - 4, t[1])); }
      const spot = tries.find(([x, y]) => !placed.some(([px, py, pw, ph]) => x < px + pw + 4 && x + l.w + 4 > px && y < py + ph + 2 && y + l.h + 2 > py));
      if (!spot) continue;
      placed.push([spot[0], spot[1], l.w, l.h]);
      want.add(p.id);
      l.el.style.transform = `translate3d(${Math.round(spot[0])}px, ${Math.round(spot[1])}px, 0)`;
      l.el.classList.toggle('is-focus', p.id === this.focusId);
    }
    for (const [id, l] of this.labels) if (!want.has(id) && l.el.isConnected) l.el.remove();
  };

  /**
   * Puts the hover callout above the province's pin (or below it when there is no room), clamped
   * so it never leaves the viewport. Returns its rectangle, padded, for the label declutter.
   */
  private placeTip(p: Province, vw: number, vh: number): [number, number, number, number] | null {
    const l = this.labels.get(p.id);
    if (!l) return null;
    const cam = this.widget.camera.positionWC;
    if (Cartesian3.dot(Cartesian3.subtract(cam, l.pos, new Cartesian3()), l.pos) < 0) return null;
    const s = SceneTransforms.worldToWindowCoordinates(this.widget.scene, l.pos, new Cartesian2());
    if (!s) return null;
    const w = this.tipW, h = this.tipH, gap = 12;
    const below = s.y - h - gap < 8;
    const x = Math.max(8, Math.min(vw - w - 8, s.x - w / 2));
    const y = below ? Math.min(vh - h - 8, s.y + gap) : s.y - h - gap;
    this.tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    return [x - 4, y - 4, w + 8, h + 8];
  }

  /* ---------------- region poverty lens ---------------- */
  setLockedRegion(region: string | null) { this.lockedRegion = region; this.applyRegion(); }
  get activeRegion() { return this.hoverRegion ?? this.lockedRegion; }

  private applyRegion() {
    const region = this.activeRegion;
    for (const p of this.provinces) {
      const e = this.pins.get(p.id);
      if (!e?.point) continue;
      const inRegion = region != null && p.region === region;
      // pins stay white with a dark ring inside the region, so they read on top of the red→green tint
      const hit = this.stormHits.has(p.id);
      // Von Restorff: provinces in the storm's wind field get an amber ring, whatever else is on
      e.point.color = new ConstantProperty(Color.WHITE.withAlpha(region && !inRegion && !hit ? 0.35 : 1));
      e.point.outlineColor = new ConstantProperty(Color.fromCssColorString(hit ? '#ff9f1a' : inRegion ? '#0f1b2d' : '#1f3590'));
      e.point.outlineWidth = new ConstantProperty(hit ? 3.5 : inRegion ? 2.5 : 1.5);
      e.point.pixelSize = new ConstantProperty(hit ? 12 : inRegion ? 10 : 7);
    }
    // Von Restorff: the rest of the map steps back (instant, no repaint) so the active region stands out
    if (this.relief) { this.relief.brightness = region ? DIM.brightness : 1; this.relief.saturation = region ? DIM.saturation : 1; }
    // the sea outside the painted tiles is the globe's base colour: dim it with the same maths, or the
    // painted area shows as a dark rectangle against the brighter sea around it
    const sea = region ? DIM_SEA : SEA_COLOR;
    this.widget.scene.globe.baseColor = sea;
    this.widget.scene.backgroundColor = sea;
    if (this.shownRegionLayer) { this.shownRegionLayer.show = false; this.shownRegionLayer = null; }
    if (region && this.fields) {
      let layer = this.regionLayers.get(region);
      if (!layer) {
        const { paint, bounds } = regionPainter(this.provinces, region);
        layer = new ImageryLayer(paintedImagery(this.fields, paint, bounds));
        this.widget.imageryLayers.add(layer);
        this.regionLayers.set(region, layer);
      }
      if (this.contours) this.widget.imageryLayers.raiseToTop(this.contours); // contours stay above the tint
      layer.show = true;
      this.shownRegionLayer = layer;
    }
    this.placeLabels();
  }

  /** Province under a screen position: a pin if one is hit, otherwise the nearest province to that land point. */
  private provinceAt(pos: Cartesian2): Province | null {
    const picked = this.widget.scene.pick(pos) as { id?: Entity } | undefined;
    const viaPin = (picked?.id as unknown as { province?: Province } | undefined)?.province;
    if (viaPin) return viaPin;
    // Fitts's Law: pins are small on screen, so anything within 22 px of a pin counts as a hit
    const near = this.pinNear(pos, 22);
    if (near) return near;
    if (!this.hf) return null;
    const ray = this.widget.camera.getPickRay(pos);
    const hit = ray && this.widget.scene.globe.pick(ray, this.widget.scene);
    if (!hit) return null;
    const c = Cartographic.fromCartesian(hit);
    const lon = CMath.toDegrees(c.longitude), lat = CMath.toDegrees(c.latitude);
    if (!inside(lon, lat) || this.hf.sample(lon, lat) <= 0) return null;
    const cos0 = Math.cos(CMath.toRadians(12.5));
    let best = 1.0, bp: Province | null = null;
    for (const p of this.provinces) {
      if (p.lat == null || p.lon == null) continue;
      const d = ((p.lon - lon) * cos0) ** 2 + (p.lat - lat) ** 2;
      if (d < best) { best = d; bp = p; }
    }
    return bp;
  }

  private pinNear(pos: Cartesian2, radius: number): Province | null {
    let best = radius * radius, bp: Province | null = null;
    const tmp = new Cartesian2(), cam = this.widget.camera.positionWC;
    for (const p of this.provinces) {
      const l = this.labels.get(p.id);
      if (!l) continue;
      if (Cartesian3.dot(Cartesian3.subtract(cam, l.pos, new Cartesian3()), l.pos) < 0) continue;
      const s = SceneTransforms.worldToWindowCoordinates(this.widget.scene, l.pos, tmp);
      if (!s) continue;
      const d = (s.x - pos.x) ** 2 + (s.y - pos.y) ** 2;
      if (d < best) { best = d; bp = p; }
    }
    return bp;
  }

  private setHover(p: Province | null) {
    const region = p?.region ?? null;
    if (region !== this.hoverRegion) { this.hoverRegion = region; this.applyRegion(); }
    this.widget.canvas.style.cursor = p ? 'pointer' : 'grab';
    const changed = p?.id !== this.hoverProvince?.id;
    this.hoverProvince = p;
    if (p && changed) {
      // Hick's / Miller's Law: one frosted pill, two data points (name, poverty) and a storm flag when it applies.
      // The region name is already in the legend, and the full numbers wait for the click (Region card).
      const hit = this.stormHits.has(p.id);
      this.tip.innerHTML = `<i></i><span></span><b></b>${hit ? '<em>in wind field</em>' : ''}`;
      (this.tip.querySelector('i') as HTMLElement).style.background = povertyColor(p.pPoverty);
      this.tip.querySelector('span')!.textContent = p.name;
      this.tip.querySelector('b')!.textContent = p.poverty2023 != null ? `${p.poverty2023.toFixed(1)}%` : 'n/a';
      this.tip.classList.toggle('is-storm', hit);
      this.tipW = this.tip.offsetWidth; this.tipH = this.tip.offsetHeight;
    }
    this.tip.classList.toggle('is-on', !!p);
    if (changed) this.placeLabels();
    this.onHover?.(p);
  }

  private click(pos: Cartesian2) {
    const p = this.provinceAt(pos);
    this.lockedRegion = p ? (this.lockedRegion === p.region && !this.hoverRegion ? null : p.region) : null;
    this.applyRegion();
    this.onSelect?.(p);
  }

  private tick = () => {
    if (this.disposed) return;
    // contours fade in as you zoom in: at national scale they would only read as speckle
    if (this.contours) this.contours.alpha = Math.max(0, Math.min(1, (1_500_000 - this.widget.camera.positionCartographic.height) / 900_000));
    if (this.pendingMove) { const m = this.pendingMove; this.pendingMove = null; this.setHover(this.provinceAt(m)); }
    this.raf = requestAnimationFrame(this.tick);
  };

  /* ---------------- cyclone simulation ---------------- */
  /** Shows a (synthetic) storm track, or removes it with null. */
  setStorm(track: TrackPoint[] | null, band: 'cone' | 'swath' = 'cone') {
    this.storm.set(track, band);
    if (!track) this.setStormHits([], []);
  }
  setStormTime(t: number) { this.storm.setTime(t); }
  /** ids = provinces in the wind field now; labelIds = the few to name on the map. */
  setStormHits(ids: string[], labelIds: string[]) {
    const same = ids.length === this.stormHits.size && ids.every((id) => this.stormHits.has(id)) && labelIds.join() === this.stormLabels.join();
    if (same) return;
    this.stormHits = new Set(ids);
    this.stormLabels = labelIds;
    this.applyRegion();
  }
  /** Frames the whole Philippine Area of Responsibility, tilted so the relief and storm layer separate. */
  frameStorm(seconds = 1.6) {
    this.savedView = null;
    this.flyToSphere(124.5, 12.6, 0, 3_400_000, -58, seconds);
  }

  /* ---------------- camera API (same shape as MapScene) ---------------- */
  resetView(instant = false) {
    this.flyToSphere(122, 12.2, 0, 2_500_000, -50, instant ? 0 : 1.4);
  }

  /** distance is in degrees of latitude, as in MapScene (1 unit = 1°). */
  flyTo(lon: number, lat: number, distance = 4.5, seconds = 2.2) {
    const h = this.hf ? Math.max(0, this.hf.sample(lon, lat)) * EXAGGERATION : 0;
    this.flyToSphere(lon, lat, h, distance * DEG_M, -42, seconds); // oblique, so the relief shows depth
  }

  private flyToSphere(lon: number, lat: number, h: number, range: number, pitchDeg: number, seconds: number) {
    const sphere = new BoundingSphere(Cartesian3.fromDegrees(lon, lat, h), 1);
    const offset = new HeadingPitchRange(0, CMath.toRadians(pitchDeg), range);
    this.widget.camera.flyToBoundingSphere(sphere, { offset, duration: this.reducedMotion ? 0 : seconds });
  }

  /**
   * Frames a whole region. leftInset / bottomInset = size (px) covered by a panel on the left
   * (desktop card) or at the bottom (phone sheet), so the region is centred in what is still visible.
   */
  focusRegion(region: string, leftInset = 0, seconds = 1.6, bottomInset = 0) {
    const ps = this.provinces.filter((p) => p.region === region && p.lat != null && p.lon != null);
    if (!ps.length) return;
    const cam = this.widget.camera;
    if (!this.savedView) this.savedView = { position: cam.position.clone(), direction: cam.direction.clone(), up: cam.up.clone() };
    const lons = ps.map((p) => p.lon!), lats = ps.map((p) => p.lat!);
    const lon = (Math.min(...lons) + Math.max(...lons)) / 2, lat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const spanM = Math.max((Math.max(...lons) - Math.min(...lons)) * Math.cos(CMath.toRadians(lat)), Math.max(...lats) - Math.min(...lats), 0.6) * DEG_M;
    const w = this.widget.canvas.clientWidth || 1, free = Math.max(0.4, (w - leftInset) / w);
    const hgt = this.widget.canvas.clientHeight || 1, freeV = Math.max(0.3, (hgt - bottomInset) / hgt);
    const range = (spanM * 1.35 + 120_000) / Math.min(free, freeV);
    // shift the target south so the region sits in the middle of the space above a bottom sheet
    const visibleH = (2 * range * Math.tan(0.4)) / Math.SQRT1_2; // ground height in view at pitch −45°
    const shiftLat = ((bottomInset / hgt / 2) * visibleH) / DEG_M;
    // shift the target west so the region sits in the middle of the uncovered area
    const visibleW = 2 * range * Math.tan(0.5); // ≈ horizontal footprint at this range
    const shiftDeg = ((leftInset / w / 2) * visibleW) / (DEG_M * Math.cos(CMath.toRadians(lat)));
    const h = this.hf ? Math.max(0, this.hf.sample(lon, lat)) * EXAGGERATION : 0;
    this.flyToSphere(lon - shiftDeg, lat - shiftLat, h, range, -45, seconds);
  }

  /** Flies back to where the camera was before focusRegion(). */
  restoreView(seconds = 1.2) {
    const v = this.savedView;
    this.savedView = null;
    if (!v) return;
    this.widget.camera.flyTo({ destination: v.position, orientation: { direction: v.direction, up: v.up }, duration: this.reducedMotion ? 0 : seconds });
  }

  zoomBy(factor: number) {
    const cam = this.widget.camera;
    const h = cam.positionCartographic.height;
    if (factor < 1) cam.zoomIn(h * (1 - factor)); else cam.zoomOut(h * (factor - 1));
  }

  setFocusRing(lon: number | null, lat?: number) {
    if (this.focus) { this.widget.entities.remove(this.focus); this.focus = undefined; }
    this.focusId = null;
    if (lon == null || lat == null) return;
    this.focusId = this.provinces.find((p) => p.lon === lon && p.lat === lat)?.id ?? null;
    const R = 0.32, pts: number[] = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      pts.push(lon + (R * Math.cos(a)) / Math.cos(CMath.toRadians(lat)), lat + R * Math.sin(a));
    }
    this.focus = this.widget.entities.add({
      polyline: { positions: Cartesian3.fromDegreesArray(pts), width: 2.5, clampToGround: true, material: new PolylineDashMaterialProperty({ color: Color.WHITE, dashLength: 14 }) },
    });
  }

  private onKey = (e: KeyboardEvent) => {
    const cam = this.widget.camera, step = cam.positionCartographic.height * 0.08;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => cam.moveLeft(step), ArrowRight: () => cam.moveRight(step),
      ArrowUp: () => cam.moveUp(step), ArrowDown: () => cam.moveDown(step),
      '+': () => this.zoomBy(0.7), '=': () => this.zoomBy(0.7), '-': () => this.zoomBy(1.4),
    };
    if (moves[e.key]) { e.preventDefault(); this.onUserMove?.(); moves[e.key](); }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.removePostRender();
    this.storm.clear();
    this.handler.destroy();
    this.widget.canvas.removeEventListener('keydown', this.onKey);
    this.labelLayer.remove();
    this.widget.destroy();
  }
}

/** How much the rest of the map steps back while a region is active (Von Restorff). */
const DIM = { brightness: 0.62, saturation: 0.55 };
const SEA_COLOR = Color.fromCssColorString(DEEP_SEA);
/** DEEP_SEA after Cesium's imagery brightness then saturation (luminance mix), as applied to the relief layer. */
const DIM_SEA = (() => {
  const r = SEA_COLOR.red * DIM.brightness, g = SEA_COLOR.green * DIM.brightness, b = SEA_COLOR.blue * DIM.brightness;
  const lum = 0.2125 * r + 0.7154 * g + 0.0721 * b;
  const mix = (c: number) => lum + (c - lum) * DIM.saturation;
  return new Color(mix(r), mix(g), mix(b), 1);
})();

const inside = (lon: number, lat: number) => lon >= DATA.west && lon <= DATA.east && lat >= DATA.south && lat <= DATA.north;

/** Rasterises the coastline polygons over DATA (≈1 km cells), dilated by a few cells. Used only as a gate. */
function landMask(outline: Feature<MultiPolygon>) {
  const W = 1390, H = 1950;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  const px = (lon: number) => ((lon - DATA.west) / (DATA.east - DATA.west)) * W;
  const py = (lat: number) => ((DATA.north - lat) / (DATA.north - DATA.south)) * H;
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.lineWidth = 8; // ≈4 cells each side
  ctx.lineJoin = 'round';
  for (const poly of outline.geometry.coordinates) {
    ctx.beginPath();
    for (const ring of poly) ring.forEach(([lon, lat], i) => (i ? ctx.lineTo(px(lon), py(lat)) : ctx.moveTo(px(lon), py(lat))));
    ctx.fill(); ctx.stroke();
  }
  const d = ctx.getImageData(0, 0, W, H).data;
  return (lon: number, lat: number) => {
    const x = Math.floor(px(lon)), y = Math.floor(py(lat));
    return x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] > 0;
  };
}
