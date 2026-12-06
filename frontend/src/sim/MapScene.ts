/**
 * MapScene: the shared 3D map used by the landing page and the cyclone simulation.
 *
 * Jakob's Law: navigation copies the convention people already know from Google Maps / Earth.
 *   - left-drag pans (grab and move the map)
 *   - right-drag (or Ctrl/Shift + drag) tilts and rotates
 *   - the wheel zooms toward the cursor
 *   - arrow keys pan when the map has keyboard focus
 *   - on-screen + / − / reset buttons (rendered by React, calling zoomBy / resetView)
 *
 * Poverty by region: hovering or clicking a province colours every province in its
 * administrative region from red (poorest) to green (least poor). The colours appear only
 * while a region is hovered or locked; otherwise markers keep their base colour.
 *
 * Terrain: real relief from bundled elevation tiles (terrain.ts), with a flat extruded
 * coastline as an instant placeholder and as the fallback if tiles cannot load.
 */
import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Feature, MultiPolygon } from 'geojson';
import type { Province } from '../data/model';
import { RISK, classOf, povertyColor } from '../lib/scales';
import { buildTerrainMesh, heightToY, loadHeightfield, toXZ, type Heightfield, type MapTheme } from './terrain';

export type Quality = 'high' | 'low';
export { toXZ };

export interface MapSceneOptions {
  theme: MapTheme;
  quality: Quality;
  /** 'priority' = columns coloured and sized by overlap score; 'neutral' = plain pins */
  markerStyle: 'priority' | 'neutral';
  home?: { target: [number, number, number]; position: [number, number, number] };
}

const THEMES = {
  light: { clear: '#e8eff6', sea: '#cfe0ee', grid: ['#b6c9dc', '#c6d6e6'], edge: '#8f9cad', land: '#f7f4ee', neutral: '#ffffff', ring: '#0f1b2d' },
  blue: { clear: '#2a45b0', sea: '#2a45b0', grid: ['#3552c4', '#304cbd'], edge: '#7d95ea', land: '#3b5bd0', neutral: '#ffffff', ring: '#ffffff' },
} as const;

export class MapScene {
  protected renderer: THREE.WebGLRenderer;
  protected labels: CSS2DRenderer;
  protected scene = new THREE.Scene();
  protected camera: THREE.PerspectiveCamera;
  protected controls: MapControls;
  protected markers = new Map<string, THREE.Mesh>();
  protected provinces: Province[];
  protected quality: Quality;
  protected reducedMotion: boolean;
  protected host: HTMLElement;
  protected heightfield: Heightfield | null = null;
  private opts: MapSceneOptions;
  private raf = 0;
  private clock = new THREE.Clock();
  private ro: ResizeObserver;
  private flatLand = new THREE.Group();
  private hitMeshes: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private pointerDirty = false;
  private downAt: { x: number; y: number } | null = null;
  private hoverRegion: string | null = null;
  private lockedRegion: string | null = null;
  private regionLabels: CSS2DObject[] = [];
  private focusRing?: THREE.Line;
  private tween: { from: THREE.Vector3; to: THREE.Vector3; camFrom: THREE.Vector3; camTo: THREE.Vector3; t: number; dur: number } | null = null;
  private disposed = false;
  /** Terrain tint: for each land vertex, the index (in this.provinces) of the nearest province centre, or -1. */
  private terrain: { mesh: THREE.Mesh; base: Float32Array; owner: Int16Array } | null = null;

  /** Fired with the province under the cursor (or null). */
  onHover?: (p: Province | null) => void;
  /** Fired on a click (not a drag). null = clicked empty map. */
  onSelect?: (p: Province | null) => void;
  onContextLost?: () => void;
  /** Fired when the user starts dragging, zooming or tilting the map. */
  onUserMove?: () => void;
  /** 'terrain' when the relief is in place, 'flat' if it failed and the fallback stays. */
  onTerrain?: (state: 'terrain' | 'flat') => void;

  constructor(host: HTMLElement, outline: Feature<MultiPolygon>, provinces: Province[], opts: MapSceneOptions) {
    this.host = host;
    this.opts = opts;
    this.provinces = provinces;
    this.quality = opts.quality;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const th = THEMES[opts.theme];

    this.renderer = new THREE.WebGLRenderer({ antialias: opts.quality === 'high', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, opts.quality === 'high' ? 2 : 1));
    this.renderer.setClearColor(th.clear);
    const canvas = this.renderer.domElement;
    canvas.tabIndex = 0; // keyboard panning
    canvas.setAttribute('aria-label', 'Interactive 3D map. Drag to pan, right-drag to tilt, scroll to zoom, arrow keys to pan.');
    canvas.style.outline = 'none';
    host.appendChild(canvas);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.onContextLost?.(); });

    this.labels = new CSS2DRenderer();
    Object.assign(this.labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    host.appendChild(this.labels.domElement);

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
    this.controls = new MapControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = false; // pan along the ground, like a map
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.minDistance = 1.2;
    this.controls.maxDistance = 38;
    this.controls.keyPanSpeed = 22;
    this.controls.listenToKeyEvents(canvas);
    // grabbing the map always wins over an automatic camera move
    this.controls.addEventListener('start', () => { this.tween = null; this.onUserMove?.(); });
    this.resetView(true);

    this.scene.fog = new THREE.Fog(th.clear, 28, 62);
    this.scene.add(new THREE.HemisphereLight('#ffffff', opts.theme === 'blue' ? '#1c2f80' : '#b9c8d8', opts.theme === 'blue' ? 1.3 : 1.5));
    const sun = new THREE.DirectionalLight('#ffffff', opts.theme === 'blue' ? 1.6 : 1.5);
    sun.position.set(-8, 10, -2); // low, from the north-west: classic cartographic hillshade
    this.scene.add(sun);

    this.buildSea(th);
    this.buildFlatLand(outline, th);
    this.buildMarkers(provinces);

    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.loop();
    this.loadTerrain();
    if (import.meta.env.DEV) (window as unknown as { __mapScene?: MapScene }).__mapScene = this; // dev-only debugging handle
  }

  /* ---------------- builders ---------------- */
  private buildSea(th: (typeof THEMES)[MapTheme]) {
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshStandardMaterial({ color: th.sea, roughness: 0.95 }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = 0;
    this.scene.add(sea);
    const grid = new THREE.GridHelper(44, 44, th.grid[0], th.grid[1]);
    const gm = grid.material as THREE.Material; gm.transparent = true; gm.opacity = 0.45;
    grid.position.y = 0.002;
    this.scene.add(grid);
  }

  /** Instant placeholder (and fallback): flat islands from the coastline polygons. */
  private buildFlatLand(outline: Feature<MultiPolygon>, th: (typeof THEMES)[MapTheme]) {
    const mat = new THREE.MeshStandardMaterial({ color: th.land, roughness: 1 });
    const edge = new THREE.LineBasicMaterial({ color: th.edge });
    for (const poly of outline.geometry.coordinates) {
      const shape = new THREE.Shape(poly[0].map(([lon, lat]) => { const v = toXZ(lon, lat); return new THREE.Vector2(v.x, -v.z); }));
      const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      this.flatLand.add(new THREE.Mesh(geo, mat));
      this.flatLand.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(poly[0].map(([lon, lat]) => toXZ(lon, lat).setY(0.041))), edge));
    }
    this.scene.add(this.flatLand);
  }

  private async loadTerrain() {
    try {
      const hf = await loadHeightfield();
      if (this.disposed) return;
      this.heightfield = hf;
      const mesh = buildTerrainMesh(hf, this.opts.theme, this.quality);
      this.scene.add(mesh);
      this.terrain = { mesh, ...this.assignOwners(mesh) };
      this.scene.remove(this.flatLand);
      this.disposeObject(this.flatLand);
      // stand every marker on the ground
      for (const p of this.provinces) {
        const m = this.markers.get(p.id);
        if (m && p.lat != null && p.lon != null) m.position.y = Math.max(0.01, heightToY(hf.sample(p.lon, p.lat)));
      }
      this.hitMeshes.forEach((h) => { h.position.y = this.markers.get(h.userData.id)!.position.y; });
      this.applyRegionColors(); // also tints the terrain if a region was already active
      this.onTerrain?.('terrain');
    } catch (e) {
      console.warn('[MapScene] terrain unavailable, keeping flat coastline', e);
      this.onTerrain?.('flat');
    }
  }

  /**
   * We have province centres, not boundaries, so each land vertex belongs to the nearest
   * province centre (a Voronoi approximation, capped at ~1°). Good enough to tint a whole
   * region on hover; it is not an official boundary and the legend does not claim it is.
   */
  private assignOwners(mesh: THREE.Mesh) {
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const base = Float32Array.from(col.array as Float32Array);
    const owner = new Int16Array(pos.count).fill(-1);
    const centres = this.provinces.map((p) => (p.lat != null && p.lon != null ? toXZ(p.lon, p.lat) : null));
    for (let i = 0; i < pos.count; i++) {
      if (pos.getY(i) <= 0) continue; // sea
      const x = pos.getX(i), z = pos.getZ(i);
      let best = 1.0, bi = -1;
      for (let k = 0; k < centres.length; k++) {
        const c = centres[k]; if (!c) continue;
        const d = (c.x - x) ** 2 + (c.z - z) ** 2;
        if (d < best) { best = d; bi = k; }
      }
      owner[i] = bi;
    }
    return { base, owner };
  }

  private tintTerrain(region: string | null) {
    if (!this.terrain) return;
    const { mesh, base, owner } = this.terrain;
    const col = mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    const arr = col.array as Float32Array;
    const tint = this.provinces.map((p) => (region && p.region === region ? new THREE.Color(povertyColor(p.pPoverty)) : null));
    // on the blue theme the base colour would push red toward pink, so the tint covers more of it
    const k = this.opts.theme === 'blue' ? 0.92 : 0.75, b = 1 - k;
    for (let i = 0; i < owner.length; i++) {
      const t = owner[i] >= 0 ? tint[owner[i]] : null;
      const j = i * 3;
      if (t) { arr[j] = base[j] * b + t.r * k; arr[j + 1] = base[j + 1] * b + t.g * k; arr[j + 2] = base[j + 2] * b + t.b * k; }
      else { arr[j] = base[j]; arr[j + 1] = base[j + 1]; arr[j + 2] = base[j + 2]; }
    }
    col.needsUpdate = true;
  }

  private buildMarkers(provinces: Province[]) {
    const neutral = this.opts.markerStyle === 'neutral';
    const geo = new THREE.CylinderGeometry(neutral ? 0.045 : 0.06, neutral ? 0.045 : 0.06, 1, 12);
    geo.translate(0, 0.5, 0);
    // Fitts's Law: thin columns are hard to hit, so each has a larger invisible hit target
    const hitGeo = new THREE.CylinderGeometry(0.2, 0.2, 1, 8); hitGeo.translate(0, 0.5, 0);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const p of provinces) {
      if (p.lat == null || p.lon == null) continue;
      const mat = new THREE.MeshStandardMaterial({ color: this.baseColor(p), emissive: '#000000', roughness: 0.55, transparent: true, opacity: 1 });
      const m = new THREE.Mesh(geo, mat);
      const pos = toXZ(p.lon, p.lat);
      m.position.set(pos.x, 0.04, pos.z);
      m.scale.y = neutral ? 0.2 : 0.08 + p.priorityScore * 0.9;
      m.userData = { id: p.id, region: p.region };
      this.markers.set(p.id, m);
      this.scene.add(m);
      const h = new THREE.Mesh(hitGeo, hitMat);
      h.position.copy(m.position); h.scale.y = Math.max(0.5, m.scale.y);
      h.userData = { id: p.id };
      this.hitMeshes.push(h);
      this.scene.add(h);
    }
  }

  protected baseColor(p: Province) {
    return this.opts.markerStyle === 'neutral' ? THEMES[this.opts.theme].neutral : RISK[classOf(p.priorityScore)];
  }

  /* ---------------- region poverty colouring ---------------- */
  /** Lock a region (e.g. from a click or the guided tour). null unlocks. */
  setLockedRegion(region: string | null) { this.lockedRegion = region; this.applyRegionColors(); }
  get activeRegion() { return this.hoverRegion ?? this.lockedRegion; }

  private applyRegionColors() {
    const region = this.activeRegion;
    this.tintTerrain(region);
    for (const p of this.provinces) {
      const m = this.markers.get(p.id);
      if (!m) continue;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (!region) { mat.color.set(this.baseColor(p)); mat.opacity = 1; continue; }
      const inRegion = p.region === region;
      mat.color.set(inRegion ? povertyColor(p.pPoverty) : this.baseColor(p));
      mat.opacity = inRegion ? 1 : 0.28;
    }
    this.refreshRegionLabels();
  }

  private refreshRegionLabels() {
    this.regionLabels.forEach((o) => o.parent?.remove(o));
    this.regionLabels = [];
    const region = this.activeRegion;
    if (!region) return;
    for (const p of this.provinces.filter((x) => x.region === region)) {
      const m = this.markers.get(p.id);
      if (!m) continue;
      const el = document.createElement('div');
      el.className = 'map-label';
      el.innerHTML = `<i style="background:${povertyColor(p.pPoverty)}"></i>${p.name} <b>${p.poverty2023 ?? '–'}%</b>`;
      const o = new CSS2DObject(el);
      o.position.set(m.position.x, m.position.y + m.scale.y + 0.08, m.position.z);
      this.scene.add(o);
      this.regionLabels.push(o);
    }
  }

  /* ---------------- pointer: hover vs click vs drag ---------------- */
  private onPointerMove = (e: PointerEvent) => {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.pointerDirty = true; // resolved once per frame in the loop (cheap)
  };
  private onPointerDown = (e: PointerEvent) => { this.downAt = { x: e.clientX, y: e.clientY }; this.renderer.domElement.style.cursor = 'grabbing'; };
  private onPointerUp = (e: PointerEvent) => {
    this.renderer.domElement.style.cursor = '';
    if (!this.downAt) return;
    const moved = Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y);
    this.downAt = null;
    if (moved > 5 || e.button !== 0) return; // it was a drag, not a click
    const p = this.pick();
    this.lockedRegion = p ? (this.lockedRegion === p.region && !this.hoverRegion ? null : p.region) : null;
    this.applyRegionColors();
    this.onSelect?.(p);
  };
  private onPointerLeave = () => { this.pointerDirty = false; this.setHover(null); };

  private pick(): Province | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.hitMeshes, false)[0];
    return hit ? this.provinces.find((p) => p.id === hit.object.userData.id) ?? null : null;
  }

  private setHover(p: Province | null) {
    const region = p?.region ?? null;
    if (region !== this.hoverRegion) { this.hoverRegion = region; this.applyRegionColors(); }
    this.renderer.domElement.style.cursor = this.downAt ? 'grabbing' : p ? 'pointer' : 'grab';
    this.onHover?.(p);
  }

  /* ---------------- camera API ---------------- */
  resetView(instant = false) {
    const h = this.opts.home ?? { target: [0, 0, 0], position: [1, 17, 14] };
    this.animateTo(new THREE.Vector3(...h.target), new THREE.Vector3(...h.position), instant ? 0 : 1.2);
  }

  /** Fly to a place, keeping a pleasant oblique view. distance is in scene units. */
  flyTo(lon: number, lat: number, distance = 4.5, seconds = 2.2) {
    const t = toXZ(lon, lat);
    if (this.heightfield) t.y = Math.max(0, heightToY(this.heightfield.sample(lon, lat)));
    const cam = t.clone().add(new THREE.Vector3(0, distance * 0.82, distance * 0.62));
    this.animateTo(t, cam, seconds);
  }

  zoomBy(factor: number) {
    const dir = this.camera.position.clone().sub(this.controls.target);
    const len = THREE.MathUtils.clamp(dir.length() * factor, this.controls.minDistance, this.controls.maxDistance);
    this.animateTo(this.controls.target.clone(), this.controls.target.clone().add(dir.setLength(len)), 0.35);
  }

  /** Dashed ring marking the place the tour is talking about. */
  setFocusRing(lon: number | null, lat?: number) {
    if (this.focusRing) { this.scene.remove(this.focusRing); this.focusRing.geometry.dispose(); this.focusRing = undefined; }
    if (lon == null || lat == null) return;
    const c = toXZ(lon, lat);
    const y = this.heightfield ? Math.max(0.02, heightToY(this.heightfield.sample(lon, lat))) + 0.03 : 0.06;
    const pts = Array.from({ length: 65 }, (_, i) => { const a = (i / 64) * Math.PI * 2; return new THREE.Vector3(c.x + Math.cos(a) * 0.32, y, c.z + Math.sin(a) * 0.32); });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: THEMES[this.opts.theme].ring, dashSize: 0.07, gapSize: 0.05, depthTest: false, transparent: true }));
    line.computeLineDistances();
    line.renderOrder = 10;
    this.focusRing = line;
    this.scene.add(line);
  }

  private animateTo(target: THREE.Vector3, cam: THREE.Vector3, seconds: number) {
    if (seconds <= 0 || this.reducedMotion) {
      this.controls.target.copy(target); this.camera.position.copy(cam); this.controls.update(); this.tween = null; return;
    }
    this.tween = { from: this.controls.target.clone(), to: target, camFrom: this.camera.position.clone(), camTo: cam, t: 0, dur: seconds };
  }

  /* ---------------- loop ---------------- */
  /** Subclasses add per-frame work here. */
  protected frame(_dt: number) { void _dt; }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    Object.assign(this.renderer.domElement.style, { width: '100%', height: '100%', display: 'block' });
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const e = tw.t < 0.5 ? 4 * tw.t ** 3 : 1 - (-2 * tw.t + 2) ** 3 / 2; // easeInOutCubic
      this.controls.target.lerpVectors(tw.from, tw.to, e);
      this.camera.position.lerpVectors(tw.camFrom, tw.camTo, e);
      if (tw.t >= 1) this.tween = null;
    }
    if (this.pointerDirty && !this.downAt) { this.pointerDirty = false; this.setHover(this.pick()); }
    this.frame(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  };

  /** Stops an in-flight camera animation, e.g. when the user grabs the map. */
  protected cancelTween() { this.tween = null; }
  protected get controlsRef() { return this.controls; }

  private disposeObject(root: THREE.Object3D) {
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); });
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    const c = this.renderer.domElement;
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointerleave', this.onPointerLeave);
    this.disposeObject(this.scene);
    this.renderer.dispose();
    c.remove();
    this.labels.domElement.remove();
  }
}

/** True if this browser can create a WebGL context. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}
