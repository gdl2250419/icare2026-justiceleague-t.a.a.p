/**
 * CesiumJS map for the landing page: a 3D globe with offline topography and the backend's
 * 18 regions coloured by their priority class.
 *
 * - Data: region outlines from /api/regions, classes and scores from /api/priority. The map draws
 *   them; it never scores or classes anything itself.
 * - Terrain: CustomHeightmapTerrainProvider fed from the bundled elevation tiles (terrain.ts, a
 *   basemap asset), exaggerated ×16 so relief reads at national scale. Shaded relief and contours
 *   are painted per tile at the zoom the camera needs (topoTiles.ts). The backend's region
 *   outlines double as the land mask that hides sea artefacts in the coarse elevation data.
 * - At rest the map is plain terrain with one neutral dot per region: no storm, no risk score. Once a
 *   simulated storm is played, every region is filled and its dot coloured by its storm risk score
 *   (regionRisk.ts, setRisk). Hovering paints that region and shows a pill; the selected and
 *   storm-reached regions get full labels. Labels never overlap.
 *
 * Jakob's Law: Google-Maps-style gestures. Left-drag moves, scroll zooms, right-drag (or
 * Ctrl/Shift+drag) tilts. Fitts's Law: the whole region area is the hover/click target.
 * Von Restorff: the hovered or selected region is drawn at full strength with a white outline
 * while the rest of the map steps back.
 */
import './cesiumBase';
import {
  BoundingSphere, CameraEventType, Cartesian2, Cartesian3, Cartographic, CesiumWidget, Color, Ellipsoid, IntersectionTests, Ray,
  CustomHeightmapTerrainProvider, HeadingPitchRange, ImageryLayer, KeyboardEventModifier,
  Math as CMath, PerspectiveFrustum, ScreenSpaceEventHandler, ScreenSpaceEventType, SceneTransforms,
} from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import type { RegionsResponse } from '../api/contract.gen';
import { fmtScore, type AnyStorm, type RainField, type RegionView } from '../api/model';
import { loadHeightfield, type Heightfield } from './terrain';
import { DEEP_SEA, DEG_M, FieldSource, highlightPainter, paintContours, paintedImagery, paintRelief, regionFillPainter } from './topoTiles';
import { NEUTRAL_COLOR, type RiskMap } from './regionRisk';
import { buildRegionGrid, type RegionGrid } from './regionGrid';
import { DRAFT_H, StormLayer, type StormLayers } from './stormLayer';

/** Extent of the bundled elevation tiles (z7, x 105–109, y 56–62), slightly inset. */
const DATA = { west: 115.4, east: 129.3, south: 2.9, north: 22.4 };
/** Vertical exaggeration. Mt Apo (2,954 m) rises ~47 km on screen: clear ridges and valleys at country scale. */
export const EXAGGERATION = 16;

export class CesiumMap {
  private widget: CesiumWidget;
  private regions: RegionView[];
  private grid: RegionGrid;
  private view = new Map<string, RegionView>();
  private hf: Heightfield | null = null;
  private fields: FieldSource | null = null;
  private resizeObs: ResizeObserver;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private handler: ScreenSpaceEventHandler;
  private contours?: ImageryLayer;
  private relief?: ImageryLayer;
  private tip: HTMLDivElement;
  private savedView: { position: Cartesian3; direction: Cartesian3; up: Cartesian3 } | null = null;
  /** phones: a zoom-out limit raised so a framed storm's whole track fits the narrow screen (0 = none) */
  private stormZoomLimit = 0;
  private highlights = new Map<string, ImageryLayer>();
  private shownHighlight: ImageryLayer | null = null;
  // smooth hover: the rest of the map dims over FADE_MS, and region highlights cross-fade
  private dim = 0;
  private dimTo = 0;
  private fadingOut = new Set<ImageryLayer>();
  private lastTick = 0;
  private hoverRegion: string | null = null;
  private lockedRegion: string | null = null;
  private pendingMove: Cartesian2 | null = null;
  private hoverPos: Cartesian2 | null = null;
  private tipW = 0;
  private tipH = 0;
  private labelLayer: HTMLDivElement;
  private labels = new Map<string, { el: HTMLDivElement; pos: Cartesian3; w: number; h: number }>();
  private removePostRender: () => void;
  private raf = 0;
  private disposed = false;
  private storm: StormLayer;
  /** Regions the storm has come within 100 km of so far (backend: storm.regions[].first_within_100km). */
  private stormHits = new Set<string>();
  /** Storm risk per region (null: no storm played yet, every region neutral). */
  private risk: RiskMap | null = null;
  private riskLayer: ImageryLayer | null = null;

  onHover?: (psgc: string | null) => void;
  onSelect?: (psgc: string | null) => void;
  onContextLost?: () => void;
  onUserMove?: () => void;
  onTerrain?: (state: 'terrain' | 'flat') => void;
  /** Plotting a custom storm: a click on the map gives a point instead of selecting a region. */
  onPick?: (lon: number, lat: number) => void;
  /** A plotted point dragged to a new place (on release). */
  onMovePoint?: (i: number, lon: number, lat: number) => void;
  /** A course drawn freehand (on release), in the order it was drawn. */
  onStroke?: (path: [number, number][]) => void;
  private pickMode: false | 'click' | 'draw' = false;
  private editable = false;           // plotted points can be dragged
  private dragging: { i: number; pts: [number, number][] } | null = null;
  private drawing: [number, number][] | null = null;
  private lastSample: Cartesian2 | null = null;
  private dragAt: Cartesian2 | null = null;  // latest pointer position of a drag, applied once per frame

  constructor(host: HTMLElement, geo: RegionsResponse, regions: RegionView[], creditContainer?: HTMLElement) {
    this.regions = regions;
    for (const r of regions) this.view.set(r.psgc, r);
    this.grid = buildRegionGrid(geo, DATA);
    const capable = (navigator.hardwareConcurrency ?? 8) > 4;
    this.widget = new CesiumWidget(host, {
      baseLayer: false, // no streamed imagery: we paint our own topography
      skyBox: false,
      skyAtmosphere: false,
      creditContainer,
      msaaSamples: capable ? 4 : 1,
      useBrowserRecommendedResolution: !capable,
    });
    if (capable) this.widget.resolutionScale = Math.min(1, 2 / (window.devicePixelRatio || 1));
    const scene = this.widget.scene;
    scene.backgroundColor = SEA_COLOR;
    scene.globe.baseColor = SEA_COLOR;
    scene.globe.showGroundAtmosphere = false;
    scene.globe.enableLighting = false;
    scene.globe.maximumScreenSpaceError = 1.5;
    scene.fog.enabled = false;
    if (scene.sun) scene.sun.show = false;
    if (scene.moon) scene.moon.show = false;
    scene.verticalExaggeration = EXAGGERATION;
    scene.globe.depthTestAgainstTerrain = false;
    scene.postProcessStages.fxaa.enabled = true;

    // Jakob's Law: Google-Maps-style gestures
    const ctl = scene.screenSpaceCameraController;
    ctl.rotateEventTypes = CameraEventType.LEFT_DRAG;
    ctl.zoomEventTypes = [CameraEventType.WHEEL, CameraEventType.PINCH];
    ctl.tiltEventTypes = [
      CameraEventType.RIGHT_DRAG, CameraEventType.MIDDLE_DRAG, CameraEventType.PINCH,
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.CTRL },
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.SHIFT },
    ];
    ctl.minimumZoomDistance = 20_000;
    this.fitZoomLimit();
    this.resizeObs = new ResizeObserver(() => this.fitZoomLimit());
    this.resizeObs.observe(this.widget.canvas);

    const canvas = this.widget.canvas;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Interactive 3D map with one dot per region, neutral until a simulated storm is played, then coloured by storm risk; hover a region to show its area. Drag to move, right-drag to tilt, scroll to zoom, arrow keys to move. The same data is in the Priorities table.');
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onContextLost?.(); });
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
    // grabbing a plotted point or drawing a course: the gesture is caught before it reaches the canvas,
    // so the camera never sees it (it would otherwise pan, and drift on with inertia after release)
    const box = this.widget.container as HTMLElement;
    box.addEventListener('pointerdown', this.onDown, true);
    box.addEventListener('pointermove', this.onDragMove, true);
    box.addEventListener('pointerup', this.onDragEnd, true);
    box.addEventListener('pointercancel', this.onDragEnd, true);
    canvas.addEventListener('pointerleave', () => { this.pendingMove = null; this.setHover(null, null); this.storm.setCursor(null); });

    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'globe-labels';
    this.tip = document.createElement('div');
    this.tip.className = 'globe-tip';
    this.labelLayer.appendChild(this.tip);
    this.labelLayer.setAttribute('aria-hidden', 'true'); // the same facts are in the region card and the Priorities table
    host.appendChild(this.labelLayer);
    this.storm = new StormLayer(this.widget, this.labelLayer, this.reducedMotion);
    this.removePostRender = scene.postRender.addEventListener(() => { this.storm.place(); this.placeLabels(); });

    this.buildLabels();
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
      this.fields = new FieldSource(raw, this.grid.isLand, DATA);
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
              out[i * N + j] = inside(lon, lat) ? Math.max(0, hf.sample(lon, lat)) : 0;
            }
          }
          return out;
        },
      });
      this.relief = new ImageryLayer(paintedImagery(fields, paintRelief, DATA));
      this.widget.imageryLayers.add(this.relief);
      // No class-colour fill at rest: the map stays plain terrain with one dot per region. A region's
      // area is painted only while it is hovered or selected (highlight layer in applyRegion).
      this.contours = new ImageryLayer(paintedImagery(fields, paintContours, DATA));
      this.widget.imageryLayers.add(this.contours);
      for (const [id, l] of this.labels) {
        const k = this.grid.ids.indexOf(id);
        const [lon, lat] = this.grid.label[k];
        l.pos = Cartesian3.fromDegrees(lon, lat, Math.max(0, hf.sample(lon, lat)) * EXAGGERATION);
      }
      this.onTerrain?.('terrain');
      this.applyRiskLayer();
      this.applyRegion();
    } catch (e) {
      console.warn('[CesiumMap] topography unavailable', e);
      this.onTerrain?.('flat');
    }
  }

  setContours(on: boolean) { if (this.contours) this.contours.show = on; }

  /* ---------------- HTML labels: one per region ---------------- */
  private buildLabels() {
    this.grid.ids.forEach((id, k) => {
      const r = this.view.get(id);
      if (!r) return;
      const el = document.createElement('div');
      el.className = 'globe-label';
      el.innerHTML = '<i></i><span></span><b></b>';
      el.querySelector('span')!.textContent = r.priority.region_short;
      const [lon, lat] = this.grid.label[k];
      this.labels.set(id, { el, pos: Cartesian3.fromDegrees(lon, lat), w: 0, h: 0 });
    });
    this.paintLabels();
  }

  private riskColor(psgc: string) { return this.risk?.get(psgc)?.color ?? NEUTRAL_COLOR; }

  /** Dot colour and number of every label: the storm risk score, or neutral and blank before a storm is played. */
  private paintLabels() {
    for (const [id, l] of this.labels) {
      (l.el.querySelector('i') as HTMLElement).style.background = this.riskColor(id);
      l.el.querySelector('b')!.textContent = fmtScore(this.risk?.get(id)?.score);
    }
  }

  /**
   * Storm risk per region (regionRisk.ts), or null for the neutral map. Fills every region with its
   * risk colour, recolours the dots and resets the cached hover highlights (their colour follows the risk).
   */
  setRisk(risk: RiskMap | null) {
    if (risk === this.risk) return;
    this.risk = risk;
    this.paintLabels();
    for (const l of this.highlights.values()) this.widget.imageryLayers.remove(l, true);
    this.highlights.clear(); this.fadingOut.clear(); this.shownHighlight = null;
    this.applyRiskLayer();
    const hover = this.hoverRegion, pos = this.hoverPos;
    if (hover) { this.hoverRegion = null; this.setHover(hover, pos); } else this.applyRegion();
  }

  private applyRiskLayer() {
    if (this.riskLayer) { this.widget.imageryLayers.remove(this.riskLayer, true); this.riskLayer = null; }
    if (!this.risk || !this.fields) return;
    const colors = this.grid.ids.map((id) => this.risk!.get(id)?.color ?? null);
    this.riskLayer = new ImageryLayer(paintedImagery(this.fields, regionFillPainter(this.grid, colors), DATA));
    this.widget.imageryLayers.add(this.riskLayer);
    if (this.contours) this.widget.imageryLayers.raiseToTop(this.contours);
  }

  /** Runs after every Cesium frame: positions labels and hides any that would overlap. */
  private placeLabels = () => {
    const scene = this.widget.scene, cam = this.widget.camera.positionWC;
    const active = this.activeRegion;
    // the region that matters most wins a collision: active, then storm-reached, then by rank
    const order = [...this.regions].sort((a, b) =>
      Number(b.psgc === active) - Number(a.psgc === active) || Number(this.stormHits.has(b.psgc)) - Number(this.stormHits.has(a.psgc))
      || (a.priority.priority_rank ?? 99) - (b.priority.priority_rank ?? 99));
    const placed: [number, number, number, number][] = this.storm.tagRect ? [this.storm.tagRect] : [];
    const vw = this.labelLayer.clientWidth, vh = this.labelLayer.clientHeight;
    const tipRect = this.hoverRegion ? this.placeTip(vw, vh) : null;
    if (tipRect) placed.push(tipRect);
    this.labelLayer.classList.toggle('is-hovering', !!tipRect);
    const want = new Set<string>();
    const tmp = new Cartesian2();
    // Progressive disclosure: at rest every region is only a dot in its class colour. The hovered region
    // gets the hover pill; the selected region and regions the replayed storm reaches get a full label.
    const small = vw < 720;
    const GAP = small ? 6 : 10; // breathing room between pills
    // phones: the dots shrink as the camera pulls back (1 at the home view, down to 0.45 when zoomed
    // out to fit a whole storm track), so they never hide the track; larger screens keep full size
    const zs = small ? Math.max(0.45, Math.min(1, (HOME_RANGE * Math.sin(CMath.toRadians(HOME_PITCH))) / Math.max(1, this.widget.camera.positionCartographic.height))) : 1;
    const zsKey = zs.toFixed(2);
    if (this.labelLayer.dataset.zs !== zsKey) { this.labelLayer.dataset.zs = zsKey; this.labelLayer.style.setProperty('--zs', zsKey); }
    const DOT = Math.max(6, Math.round(12 * zs));
    // zoomed far out on a phone, regions the storm reaches stay dots (their colour still shows the
    // risk); only the selected region keeps its name pill
    const pills = zs >= 0.75;
    const full = (id: string) => id !== this.hoverRegion && (id === active || (pills && this.stormHits.has(id)));
    const visible = (l: { pos: Cartesian3 }) => Cartesian3.dot(Cartesian3.subtract(cam, l.pos, new Cartesian3()), l.pos) >= 0;
    const overlaps = (x: number, y: number, w: number, hh: number, gap: number) =>
      placed.some(([px, py, pw, ph]) => x < px + pw + gap && x + w + gap > px && y < py + ph + gap && y + hh + gap > py);
    // full labels first (they win collisions), then the dots
    for (const pass of [true, false]) {
      for (const r of order) {
        if (full(r.psgc) !== pass) continue;
        const l = this.labels.get(r.psgc);
        if (!l || !visible(l)) continue;
        const s = SceneTransforms.worldToWindowCoordinates(scene, l.pos, tmp);
        if (!s) continue;
        if (!l.el.isConnected) this.labelLayer.appendChild(l.el);
        l.el.classList.toggle('is-dot', !pass);
        l.el.classList.toggle('is-focus', pass && r.psgc === active);
        l.el.classList.toggle('is-storm', pass && this.stormHits.has(r.psgc));
        let spot: [number, number] | undefined;
        if (pass) {
          const w = l.el.offsetWidth, hh = l.el.offsetHeight;
          const tries: [number, number][] = [[s.x - w / 2, s.y - hh / 2], [s.x - w / 2, s.y - hh - 10], [s.x - w / 2, s.y + 10]];
          for (const t of tries) { t[0] = Math.max(4, Math.min(vw - w - 4, t[0])); t[1] = Math.max(4, Math.min(vh - hh - 4, t[1])); }
          spot = tries.find(([x, y]) => !overlaps(x, y, w, hh, GAP));
          if (spot) placed.push([spot[0], spot[1], w, hh]);
        } else {
          const x = s.x - DOT / 2, y = s.y - DOT / 2;
          if (!overlaps(x, y, DOT, DOT, 0)) spot = [x, y]; // a dot never sits under a pill
        }
        if (!spot) { l.el.remove(); continue; }
        want.add(r.psgc);
        l.el.style.transform = `translate3d(${Math.round(spot[0])}px, ${Math.round(spot[1])}px, 0)`;
      }
    }
    for (const [id, l] of this.labels) if (!want.has(id) && l.el.isConnected) l.el.remove();
  };

  /** The hover pill follows the pointer, kept inside the viewport. Returns its rectangle for the declutter. */
  private placeTip(vw: number, vh: number): [number, number, number, number] | null {
    const s = this.hoverPos;
    if (!s) return null;
    const w = this.tipW, h = this.tipH, gap = 16;
    const below = s.y - h - gap < 8;
    const x = Math.max(8, Math.min(vw - w - 8, s.x - w / 2));
    const y = below ? Math.min(vh - h - 8, s.y + gap) : s.y - h - gap;
    this.tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    return [x - 4, y - 4, w + 8, h + 8];
  }

  /* ---------------- region highlight ---------------- */
  setLockedRegion(psgc: string | null) { this.lockedRegion = psgc; this.applyRegion(); }
  get activeRegion() { return this.hoverRegion ?? this.lockedRegion; }

  private applyRegion() {
    const region = this.activeRegion;
    // Von Restorff: the rest of the map steps back so the active region stands out. The change is
    // animated in tick() (Doherty: under 300 ms, so it reads as a response, not a wait).
    this.dimTo = region ? 1 : 0;
    const prev = this.shownHighlight;
    this.shownHighlight = null;
    const k = region ? this.grid.ids.indexOf(region) : -1;
    if (region && k >= 0 && this.fields) {
      let layer = this.highlights.get(region);
      if (!layer) {
        const color = this.riskColor(region);
        const { paint, bounds } = highlightPainter(this.grid, k, color);
        layer = new ImageryLayer(paintedImagery(this.fields, paint, bounds));
        this.widget.imageryLayers.add(layer);
        this.highlights.set(region, layer);
      }
      if (this.contours) this.widget.imageryLayers.raiseToTop(this.contours);
      if (layer !== prev) { if (!this.fadingOut.has(layer)) layer.alpha = 0; this.fadingOut.delete(layer); }
      layer.show = true;
      this.shownHighlight = layer;
    }
    if (prev && prev !== this.shownHighlight) this.fadingOut.add(prev);
    if (this.reducedMotion) this.stepFade(1);
    this.placeLabels();
  }

  /**
   * Region under a screen position, from the backend's outlines. Fitts's Law: narrow islands (Palawan
   * is only a few pixels wide at national zoom), small islands and the thin gaps between regions get a
   * forgiving target: on sea, the nearest region within HOVER_SLOP_PX screen pixels counts.
   */
  private regionAt(pos: Cartesian2): string | null {
    const scene = this.widget.scene;
    const ray = this.widget.camera.getPickRay(pos);
    const hit = ray && scene.globe.pick(ray, scene);
    if (!hit) return null;
    const c = Cartographic.fromCartesian(hit);
    const lon = CMath.toDegrees(c.longitude), lat = CMath.toDegrees(c.latitude);
    const k = this.grid.at(lon, lat);
    if (k >= 0) return this.grid.ids[k];
    // metres per screen pixel at the picked point, then search rings outward in degrees
    const mpp = this.widget.camera.getPixelSize(new BoundingSphere(hit, 0), scene.drawingBufferWidth, scene.drawingBufferHeight) * (scene.drawingBufferWidth / this.widget.canvas.clientWidth);
    const dLat = mpp / 111_320, dLon = dLat / Math.max(0.2, Math.cos(c.latitude));
    for (let r = 2; r <= HOVER_SLOP_PX; r += 2) {
      const steps = Math.max(8, Math.round(r * 1.6));
      for (let i = 0; i < steps; i++) {
        const t = (i / steps) * Math.PI * 2;
        const j = this.grid.at(lon + Math.cos(t) * r * dLon, lat + Math.sin(t) * r * dLat);
        if (j >= 0) return this.grid.ids[j];
      }
    }
    return null;
  }

  private setHover(psgc: string | null, pos: Cartesian2 | null) {
    const changed = psgc !== this.hoverRegion;
    this.hoverPos = pos;
    if (changed) {
      this.hoverRegion = psgc;
      const r = psgc ? this.view.get(psgc) : null;
      if (r) {
        // Hick's / Miller's Law: one pill with the region, its class and its score; the rest waits for the click
        const hit = this.stormHits.has(r.psgc), risk = this.risk?.get(r.psgc);
        this.tip.innerHTML = `<i></i><span></span><b></b>${hit ? '<em>storm within 100 km</em>' : ''}`;
        (this.tip.querySelector('i') as HTMLElement).style.background = this.riskColor(r.psgc);
        this.tip.querySelector('span')!.textContent = `${r.priority.region_short} · ${risk ? `${risk.level} risk` : 'no storm simulated'}`;
        this.tip.querySelector('b')!.textContent = fmtScore(risk?.score);
        this.tip.classList.toggle('is-storm', hit);
        this.tipW = this.tip.offsetWidth; this.tipH = this.tip.offsetHeight;
      }
      this.applyRegion();
      this.onHover?.(psgc);
    }
    this.tip.classList.toggle('is-on', !!psgc);
    this.widget.canvas.style.cursor = this.pickMode ? 'crosshair' : psgc ? 'pointer' : 'grab';
    if (!changed) this.placeLabels();
  }

  /** Index of the plotted point under a screen position (within a finger's reach), or -1. */
  private dotAt(pos: Cartesian2): number {
    const pts = this.storm.draftPoints, tmp = new Cartesian2();
    let best = -1, bestD = 16 * 16;
    pts.forEach(([x, y], i) => {
      const s = SceneTransforms.worldToWindowCoordinates(this.widget.scene, Cartesian3.fromDegrees(x, y, DRAFT_H), tmp);
      if (!s) return;
      const d = (s.x - pos.x) ** 2 + (s.y - pos.y) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  private local(e: PointerEvent) {
    const r = this.widget.canvas.getBoundingClientRect();
    return new Cartesian2(e.clientX - r.left, e.clientY - r.top);
  }

  /** Pointer down: grab a plotted point, or start drawing a course. Otherwise the map takes it. */
  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || e.target !== this.widget.canvas || this.dragging || this.drawing) return;
    const pos = this.local(e);
    const i = this.editable ? this.dotAt(pos) : -1;
    if (i >= 0) this.dragging = { i, pts: this.storm.draftPoints.map((p) => [...p] as [number, number]) };
    else if (this.pickMode === 'draw') {
      const p = this.plotPoint(pos);
      this.drawing = p ? [p] : [];
      this.lastSample = pos;
    } else return;
    e.stopPropagation(); e.preventDefault();
    this.widget.canvas.setPointerCapture?.(e.pointerId);
    this.widget.camera.cancelFlight();
    this.storm.setCursor(null);
    this.widget.canvas.style.cursor = this.dragging ? 'grabbing' : 'crosshair';
  };
  private onDragMove = (e: PointerEvent) => {
    if (!this.dragging && !this.drawing) return;
    e.stopPropagation();
    this.dragAt = this.local(e);
  };
  private onDragEnd = (e: PointerEvent) => {
    if (!this.dragging && !this.drawing) return;
    e.stopPropagation();
    this.dragAt = this.local(e);
    this.release();
  };

  /** Pointer moved while a point is held or a course is being drawn. */
  private drag(pos: Cartesian2) {
    const p = this.plotPoint(pos);
    if (!p) return;
    if (this.dragging) {
      this.dragging.pts[this.dragging.i] = p;
      this.storm.setDraft(this.dragging.pts);
    } else if (this.drawing) {
      // a sample every few pixels is plenty; the course is simplified on release
      if (this.lastSample && Cartesian2.distance(this.lastSample, pos) < 4) return;
      this.lastSample = Cartesian2.clone(pos);
      this.drawing.push(p);
      this.storm.setStroke(this.drawing);
    }
  }

  private release() {
    if (!this.dragging && !this.drawing) return;
    if (this.dragAt) { this.drag(this.dragAt); this.dragAt = null; }
    const d = this.dragging, path = this.drawing;
    this.dragging = null; this.drawing = null; this.lastSample = null;
    this.storm.setStroke(null);
    if (d) { const [x, y] = d.pts[d.i]; this.onMovePoint?.(d.i, x, y); }
    else if (path && path.length > 1) this.onStroke?.(path);
  }

  private click(pos: Cartesian2) {
    if (this.pickMode === 'draw') return;
    if (this.pickMode) {
      const p = this.plotPoint(pos);
      if (p) this.onPick?.(p[0], p[1]);
      return;
    }
    const r = this.regionAt(pos);
    this.lockedRegion = r;
    this.applyRegion();
    this.onSelect?.(r);
  }

  /** Advances the hover fade by `k` (0..1 of the full fade). */
  private stepFade(k: number) {
    this.dim = this.dimTo > this.dim ? Math.min(this.dimTo, this.dim + k) : Math.max(this.dimTo, this.dim - k);
    const e = this.dim * this.dim * (3 - 2 * this.dim); // smoothstep easing
    if (this.relief) { this.relief.brightness = 1 - (1 - DIM.brightness) * e; this.relief.saturation = 1 - (1 - DIM.saturation) * e; }
    const sea = seaAt(this.relief?.brightness ?? 1, this.relief?.saturation ?? 1);
    this.widget.scene.globe.baseColor = sea;
    this.widget.scene.backgroundColor = sea;
    if (this.shownHighlight) this.shownHighlight.alpha = Math.min(1, this.shownHighlight.alpha + k);
    for (const l of this.fadingOut) { l.alpha = Math.max(0, l.alpha - k); if (l.alpha === 0) { l.show = false; this.fadingOut.delete(l); } }
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now(), dt = this.lastTick ? now - this.lastTick : 16;
    this.lastTick = now;
    if (this.dim !== this.dimTo || this.fadingOut.size || (this.shownHighlight && this.shownHighlight.alpha < 1)) this.stepFade(this.reducedMotion ? 1 : Math.min(1, dt / FADE_MS));
    if (this.contours) this.contours.alpha = Math.max(0, Math.min(1, (1_500_000 - this.widget.camera.positionCartographic.height) / 900_000));
    if (this.dragAt && (this.dragging || this.drawing)) { this.drag(this.dragAt); this.dragAt = null; }
    if (this.pendingMove) {
      const m = this.pendingMove; this.pendingMove = null;
      if (!this.dragging && !this.drawing) {
        if (this.pickMode === 'click') this.storm.setCursor(this.plotPoint(m));
        this.setHover(this.regionAt(m), m);
        if (this.editable && this.dotAt(m) >= 0) { this.storm.setCursor(null); this.widget.canvas.style.cursor = 'grab'; }
      }
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  /* ---------------- cyclone ---------------- */
  /** rain: the simulated rain profile (simulated storms only); t0: hours from the first frame to the advisory (simulated storms only). */
  setStorm(storm: AnyStorm | null, par: number[][], rain: RainField | null = null, t0: number | null = null) {
    this.storm.set(storm, par, rain, t0);
    if (!storm) this.setStormHits([]);
  }
  setStormLayers(layers: StormLayers) { this.storm.setLayers(layers); }
  /** Points of a custom storm being plotted, and whether a click adds one. */
  setStormDraft(points: [number, number][]) { this.storm.setDraft(points); }
  /**
   * Where a plotted point goes for a screen position. Storm graphics float DRAFT_H above the ground
   * (so they clear the raised terrain); picking the ground instead would put the dot, on the tilted
   * map, visibly away from the pointer. So the pointer's ray meets a shell at that height, and the
   * dot is drawn exactly under the pointer.
   */
  private plotPoint(pos: Cartesian2): [number, number] | null {
    const ray = this.widget.camera.getPickRay(pos);
    if (!ray) return null;
    const r = Ellipsoid.WGS84.radii;
    const shell = new Ellipsoid(r.x + DRAFT_H, r.y + DRAFT_H, r.z + DRAFT_H);
    const hit = IntersectionTests.rayEllipsoid(ray, shell);
    if (!hit) return null;
    const c = Cartographic.fromCartesian(Ray.getPoint(ray, hit.start), Ellipsoid.WGS84);
    return [CMath.toDegrees(c.longitude), CMath.toDegrees(c.latitude)];
  }
  /**
   * How the map takes a custom storm's track: 'click' adds a point per click, 'draw' takes a course
   * drawn with the pointer held down. editable: plotted points can be dragged to a new place.
   */
  setPickMode(on: false | 'click' | 'draw', editable = false) {
    if (on !== 'click') this.storm.setCursor(null);
    this.pickMode = on;
    this.editable = editable;
    // leaving draw mode mid-stroke (Esc) drops the stroke
    if (on !== 'draw' && this.drawing) { this.drawing = null; this.lastSample = null; this.dragAt = null; this.storm.setStroke(null); }
    if (!editable) this.release();
    this.widget.canvas.style.cursor = on ? 'crosshair' : 'grab';
    this.widget.canvas.setAttribute('aria-describedby', on ? 'plot-hint' : '');
  }
  /** Forecast cone and a past track to compare with (hypothetical storm only); set after setStorm. */
  setStormOverlay(cone: number[][] | null, compare: { lon: number[]; lat: number[]; label: string } | null) { this.storm.setOverlay(cone, compare); }
  setStormTime(t: number) { this.storm.setTime(t); }
  setStormHits(ids: string[]) {
    if (ids.length === this.stormHits.size && ids.every((id) => this.stormHits.has(id))) return;
    this.stormHits = new Set(ids);
    this.placeLabels();
  }
  /**
   * Shows a picked storm with the map still centred on the Philippines (the same centre and tilt as
   * the home view), so choosing a storm never swings the country off-centre. The camera only pulls
   * back as far as the storm's track (backend bbox) needs, and never past the zoom-out limit.
   */
  frameStorm(bbox: number[], seconds = 1.6, insets: { left?: number; bottom?: number } = {}) {
    this.savedView = null;
    if ((this.widget.canvas.clientWidth || 0) <= PHONE_MAX_W) { this.frameStormPhone(bbox, seconds, insets.bottom ?? 0); return; }
    const [w, s, e, n] = bbox;
    const [clon, clat] = HOME_CENTRE;
    const cos = Math.cos(CMath.toRadians(clat));
    // widest reach of the track from the centre, east-west and north-south, in metres
    const reach = Math.max(Math.abs(w - clon) * cos, Math.abs(e - clon) * cos, Math.abs(s - clat), Math.abs(n - clat)) * DEG_M;
    // cards over the map (left panel, bottom controls): fit the view into what they leave open
    const cw = this.widget.canvas.clientWidth || 1, ch = this.widget.canvas.clientHeight || 1;
    const left = Math.min(insets.left ?? 0, cw * 0.6), bottom = Math.min(insets.bottom ?? 0, ch * 0.6);
    const free = Math.max(0.4, Math.min((cw - left) / cw, (ch - bottom) / ch));
    // (×0.92: on a long tilted view the Earth's curvature adds a little height)
    const limit = (0.92 * this.widget.scene.screenSpaceCameraController.maximumZoomDistance) / Math.sin(CMath.toRadians(HOME_PITCH));
    const range = Math.min(limit, Math.max(HOME_RANGE, reach * 1.25) / Math.sqrt(free));
    // move the camera's centre so the Philippines sits in the middle of the open area
    const visibleW = 2 * range * Math.tan(0.5), visibleH = (2 * range * Math.tan(0.4)) / Math.SQRT1_2;
    const shiftLon = ((left / cw / 2) * visibleW) / (DEG_M * cos);
    const shiftLat = ((bottom / ch / 2) * visibleH) / DEG_M;
    this.flyToSphere(clon - shiftLon, clat - shiftLat, 0, range, -HOME_PITCH, seconds);
  }

  /**
   * Phones (portrait screens are narrow): the desktop fit above assumes a wide view, so on a phone the
   * track ran off the sides. Here the camera stays centred on the Philippines (same centre and tilt)
   * and pulls back until the whole track, both sides of the centre, fits the screen's real field of
   * view, above the bottom controls. The zoom-out limit is raised to match while the storm is shown.
   */
  private frameStormPhone(bbox: number[], seconds: number, bottomInset: number) {
    const [w, s, e, n] = bbox;
    const [clon, clat] = HOME_CENTRE;
    const cos = Math.cos(CMath.toRadians(clat));
    const { fovx, fovy } = this.fovs();
    const ch = this.widget.canvas.clientHeight || 1;
    // the bottom controls can be minimised, so they claim at most a third of the screen
    const bottom = Math.min(bottomInset, ch * 0.33);
    const openH = (ch - bottom) / ch;
    const MARGIN = 1.12;
    const reachEW = Math.max(Math.abs(w - clon), Math.abs(e - clon)) * cos * DEG_M * MARGIN;
    const reachNS = Math.max(Math.abs(s - clat), Math.abs(n - clat)) * DEG_M * MARGIN;
    const sinP = Math.sin(CMath.toRadians(HOME_PITCH));
    // camera distance along the tilted view: east-west by the horizontal angle; north-south is
    // stretched on the ground by the tilt and must fit in the part of the screen left open
    const rangeEW = reachEW / Math.tan(fovx / 2);
    const rangeNS = (reachNS * sinP) / (Math.tan(fovy / 2) * openH);
    const range = Math.max(HOME_RANGE, rangeEW, rangeNS);
    this.stormZoomLimit = (range * sinP) / 0.92;
    this.fitZoomLimit();
    // lift the centre so the Philippines sits in the middle of the open area above the controls
    const visibleH = (2 * range * Math.tan(fovy / 2)) / sinP;
    const shiftLat = ((bottom / ch / 2) * visibleH) / DEG_M;
    this.flyToSphere(clon, clat - shiftLat, 0, range, -HOME_PITCH, seconds);
  }

  private fovs() {
    const fr = this.widget.camera.frustum;
    const c = this.widget.canvas, aspect = (c.clientWidth || 1) / (c.clientHeight || 1);
    const fov = fr instanceof PerspectiveFrustum && fr.fov ? fr.fov : 1;
    const t = Math.tan(fov / 2);
    return { fovy: aspect >= 1 ? 2 * Math.atan(t / aspect) : fov, fovx: aspect >= 1 ? fov : 2 * Math.atan(t * aspect) };
  }

  /**
   * Zoom-out limit: the highest camera that still fills the screen with the Philippines (plus a
   * margin), worked out from the current screen shape and field of view. Further out the country
   * would shrink to a model on a globe; a phone in portrait and a wide monitor get different limits.
   */
  private fitZoomLimit() {
    const fr = this.widget.camera.frustum;
    const c = this.widget.canvas, aspect = (c.clientWidth || 1) / (c.clientHeight || 1);
    if (!(fr instanceof PerspectiveFrustum) || !fr.fov) { this.widget.scene.screenSpaceCameraController.maximumZoomDistance = 3_500_000; return; }
    // Cesium's fov is the horizontal angle on a landscape screen and the vertical one on a portrait screen
    const t = Math.tan(fr.fov / 2);
    const fovy = aspect >= 1 ? 2 * Math.atan(t / aspect) : fr.fov;
    const fovx = aspect >= 1 ? fr.fov : 2 * Math.atan(t * aspect);
    const MARGIN = 1.35;
    const needH = (PH_SPAN_NS_M * MARGIN) / (2 * Math.tan(fovy / 2));
    const needW = (PH_SPAN_EW_M * MARGIN) / (2 * Math.tan(fovx / 2));
    // the map is viewed tilted (resetView: 50° down), so the camera is further away than it is high:
    // the limit is the height that puts it at the needed distance along that view
    this.widget.scene.screenSpaceCameraController.maximumZoomDistance = Math.max(Math.max(needH, needW) * Math.sin(CMath.toRadians(HOME_PITCH)), this.stormZoomLimit);
  }

  /* ---------------- camera ---------------- */
  resetView(instant = false) { this.stormZoomLimit = 0; this.fitZoomLimit(); this.flyToSphere(HOME_CENTRE[0], HOME_CENTRE[1], 0, HOME_RANGE, -HOME_PITCH, instant ? 0 : 1.4); }

  private flyToSphere(lon: number, lat: number, h: number, range: number, pitchDeg: number, seconds: number) {
    const sphere = new BoundingSphere(Cartesian3.fromDegrees(lon, lat, h), 1);
    const offset = new HeadingPitchRange(0, CMath.toRadians(pitchDeg), range);
    this.widget.camera.flyToBoundingSphere(sphere, { offset, duration: this.reducedMotion ? 0 : seconds });
  }

  /**
   * Frames a whole region. leftInset / bottomInset = size (px) covered by a panel on the left
   * (desktop card) or at the bottom (phone sheet), so the region is centred in what is still visible.
   */
  focusRegion(psgc: string, leftInset = 0, seconds = 1.6, bottomInset = 0) {
    const k = this.grid.ids.indexOf(psgc);
    if (k < 0) return;
    const b = this.grid.bounds[k];
    const cam = this.widget.camera;
    if (!this.savedView) this.savedView = { position: cam.position.clone(), direction: cam.direction.clone(), up: cam.up.clone() };
    const lon = (b.west + b.east) / 2, lat = (b.south + b.north) / 2;
    const spanM = Math.max((b.east - b.west) * Math.cos(CMath.toRadians(lat)), b.north - b.south, 0.6) * DEG_M;
    const w = this.widget.canvas.clientWidth || 1, free = Math.max(0.4, (w - leftInset) / w);
    const hgt = this.widget.canvas.clientHeight || 1, freeV = Math.max(0.3, (hgt - bottomInset) / hgt);
    const range = (spanM * 1.1 + 120_000) / Math.min(free, freeV);
    const visibleH = (2 * range * Math.tan(0.4)) / Math.SQRT1_2;
    const shiftLat = ((bottomInset / hgt / 2) * visibleH) / DEG_M;
    const visibleW = 2 * range * Math.tan(0.5);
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

  /** +/− buttons and keys. camera.zoomIn/zoomOut ignore the wheel limits, so they are applied here too. */
  zoomBy(factor: number) {
    const cam = this.widget.camera, ctl = this.widget.scene.screenSpaceCameraController;
    const h = cam.positionCartographic.height;
    const target = Math.min(ctl.maximumZoomDistance, Math.max(ctl.minimumZoomDistance, h * factor));
    if (target < h) cam.zoomIn(h - target); else if (target > h) cam.zoomOut(target - h);
    // on a tilted view, moving along the view direction changes height by less than the distance:
    // pull back inside the limit if the step overshot it
    for (let i = 0; i < 3 && cam.positionCartographic.height > ctl.maximumZoomDistance + 1; i++) cam.zoomIn(cam.positionCartographic.height - ctl.maximumZoomDistance);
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
    const box = this.widget.container as HTMLElement;
    box.removeEventListener('pointerdown', this.onDown, true);
    box.removeEventListener('pointermove', this.onDragMove, true);
    box.removeEventListener('pointerup', this.onDragEnd, true);
    box.removeEventListener('pointercancel', this.onDragEnd, true);
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.removePostRender();
    this.resizeObs.disconnect();
    this.storm.dispose();
    this.handler.destroy();
    this.widget.canvas.removeEventListener('keydown', this.onKey);
    this.labelLayer.remove();
    this.widget.destroy();
  }
}

/** Home view: the centre of the Philippines, seen from 2,500 km at 50° down. */
const HOME_CENTRE = [122, 12.2] as const;
const HOME_RANGE = 2_500_000;
const HOME_PITCH = 50;
/** below this map width the storm framing uses the phone fit (frameStormPhone) */
const PHONE_MAX_W = 720;

/** The Philippines, from the backend region outlines (about 4.6–21.1° N, 116.9–126.6° E). */
const PH_SPAN_NS_M = 1_830_000;
const PH_SPAN_EW_M = 1_070_000;

/** How much the rest of the map steps back while a region is active (Von Restorff). */
const DIM = { brightness: 0.62, saturation: 0.55 };
const SEA_COLOR = Color.fromCssColorString(DEEP_SEA);
const FADE_MS = 240;
/** How far (screen px) from a coast the pointer may be and still pick that region. */
const HOVER_SLOP_PX = 12;
/** DEEP_SEA after Cesium's imagery brightness then saturation, as applied to the relief layer, so no dark rectangle shows. */
function seaAt(brightness: number, saturation: number) {
  const r = SEA_COLOR.red * brightness, g = SEA_COLOR.green * brightness, b = SEA_COLOR.blue * brightness;
  const lum = 0.2125 * r + 0.7154 * g + 0.0721 * b;
  const mix = (c: number) => lum + (c - lum) * saturation;
  return new Color(mix(r), mix(g), mix(b), 1);
}

const inside = (lon: number, lat: number) => lon >= DATA.west && lon <= DATA.east && lat >= DATA.south && lat <= DATA.north;
