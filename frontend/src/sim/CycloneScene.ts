/**
 * CycloneScene: the cyclone simulation, built on the shared MapScene (terrain, map-style
 * navigation, region poverty colouring). This class adds only the storm, track and cone.
 *
 * Robustness choices for a live presentation:
 *  - Storm textures are generated procedurally, so there are no image assets to fail.
 *  - Quality levels cap the pixel ratio, particle counts and terrain resolution. A watchdog drops
 *    to "low" if frames run slow.
 *  - Context loss is reported to the page, which swaps to the 2D fallback.
 *
 * Coordinates: 1 scene unit = 1 degree of latitude. x = east, z = south, y = up.
 */
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Feature, MultiPolygon } from 'geojson';
import type { TrackPoint } from '../data/cyclones';
import type { Province } from '../data/model';
import { interpolateTrack, windRadiusKm } from '../lib/geo';
import { MapScene, toXZ, type Quality } from './MapScene';
import { conePolygon, sampleTrack } from './track';

export { webglAvailable } from './MapScene';
export type { Quality };
export interface Layers { cone: boolean; wind: boolean; rain: boolean; surge: boolean; markers: boolean; }

const KM = 1 / 111; // km to scene units

export class CycloneScene extends MapScene {
  private storm = new THREE.Group();
  private cloud!: THREE.Mesh;
  private spiral!: THREE.Points;
  private windArrows!: THREE.InstancedMesh;
  private rain!: THREE.Points;
  private surge!: THREE.Mesh;
  private coneMesh?: THREE.Mesh;
  private trackTube?: THREE.Mesh;
  private trackFuture?: THREE.Line;
  private analogLine?: THREE.Line;
  private labelObjs: CSS2DObject[] = [];
  private track: TrackPoint[] = [];
  private tubeSegments = 0;
  private t = 0;
  private layers: Layers = { cone: true, wind: true, rain: true, surge: true, markers: true };
  private follow = true;
  private frameTimes: number[] = [];
  private dummy = new THREE.Object3D();

  onQualityDrop?: () => void;

  constructor(host: HTMLElement, outline: Feature<MultiPolygon>, provinces: Province[], quality: Quality) {
    super(host, outline, provinces, { theme: 'light', quality, markerStyle: 'priority' });
    this.buildStorm();
    this.scene.add(this.storm);
    this.onUserMove = () => { this.follow = false; };
  }

  /* ---------------- storm ---------------- */
  private cloudTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(128, 128, 8, 128, 128, 128);
    grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(0.08, 'rgba(255,255,255,0.95)');
    grd.addColorStop(0.5, 'rgba(240,244,250,0.65)'); grd.addColorStop(1, 'rgba(240,244,250,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    g.globalCompositeOperation = 'destination-out';
    for (let arm = 0; arm < 4; arm++) {
      g.beginPath();
      for (let k = 0; k < 120; k++) {
        const r = 14 + k * 0.95, a = arm * (Math.PI / 2) + k * 0.06;
        g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
      }
      g.lineWidth = 7; g.strokeStyle = 'rgba(0,0,0,0.35)'; g.stroke();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private buildStorm() {
    const hi = this.quality === 'high';
    // cloud disc
    this.cloud = new THREE.Mesh(new THREE.CircleGeometry(3.2, 64), new THREE.MeshBasicMaterial({ map: this.cloudTexture(), transparent: true, depthWrite: false, opacity: 0.9 }));
    this.cloud.rotation.x = -Math.PI / 2; this.cloud.position.y = 1.2;
    this.storm.add(this.cloud);

    // spiral particles (counter-clockwise rotation: Northern Hemisphere)
    const n = hi ? 2600 : 700;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const arm = i % 3, k = Math.random();
      const r = 0.25 + k * 3.0, a = arm * ((2 * Math.PI) / 3) + Math.log(r + 1) * 3.2 + (Math.random() - 0.5) * 0.5;
      pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 2] = Math.sin(a) * r; pos[i * 3 + 1] = 0.6 + Math.random() * 0.9 * (1 - k * 0.6);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.spiral = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: hi ? 0.07 : 0.1, transparent: true, opacity: 0.85, depthWrite: false }));
    this.storm.add(this.spiral);

    // eye wall
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.07, 10, 40), new THREE.MeshStandardMaterial({ color: '#5b2a86', emissive: '#2a0f45' }));
    eye.rotation.x = Math.PI / 2; eye.position.y = 0.9;
    this.storm.add(eye);

    // wind field: tangential arrows on three rings, coloured by relative speed
    const arrowGeo = new THREE.ConeGeometry(0.05, 0.22, 6); arrowGeo.rotateZ(-Math.PI / 2);
    const rings = [0.7, 1.4, 2.2], per = hi ? 20 : 10;
    this.windArrows = new THREE.InstancedMesh(arrowGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), rings.length * per);
    const cols = ['#7f2418', '#c2502b', '#e88a45'];
    let idx = 0;
    rings.forEach((r, ri) => {
      for (let k = 0; k < per; k++) {
        const a = (k / per) * Math.PI * 2;
        this.dummy.position.set(Math.cos(a) * r, 0.75, Math.sin(a) * r); // above the highest peaks
        this.dummy.rotation.set(0, -a + Math.PI, 0); // tangent, counter-clockwise
        this.dummy.updateMatrix();
        this.windArrows.setMatrixAt(idx, this.dummy.matrix);
        this.windArrows.setColorAt(idx, new THREE.Color(cols[ri]));
        idx++;
      }
    });
    this.storm.add(this.windArrows);

    // rain
    const rn = hi ? 1800 : 400;
    const rp = new Float32Array(rn * 3);
    for (let i = 0; i < rn; i++) { const r = Math.sqrt(Math.random()) * 2.4, a = Math.random() * Math.PI * 2; rp[i * 3] = Math.cos(a) * r; rp[i * 3 + 1] = Math.random() * 1.2; rp[i * 3 + 2] = Math.sin(a) * r; }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    this.rain = new THREE.Points(rg, new THREE.PointsMaterial({ color: '#3672ae', size: hi ? 0.035 : 0.05, transparent: true, opacity: 0.55, depthWrite: false }));
    this.storm.add(this.rain);

    // storm surge indication: translucent ring on the water around the core
    this.surge = new THREE.Mesh(new THREE.RingGeometry(0.4, 1.0, 48), new THREE.MeshBasicMaterial({ color: '#163f73', transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
    this.surge.rotation.x = -Math.PI / 2; this.surge.position.y = 0.02;
    this.storm.add(this.surge);
  }

  /* ---------------- public API ---------------- */
  setTrack(track: TrackPoint[], analog?: TrackPoint[]) {
    this.track = track;
    [this.coneMesh, this.trackTube, this.trackFuture, this.analogLine].forEach((o) => { if (o) { this.scene.remove(o); o.geometry.dispose(); } });

    // uncertainty cone
    const ring = conePolygon(track).map(([lon, lat]) => { const v = toXZ(lon, lat); return new THREE.Vector2(v.x, -v.z); });
    const cg = new THREE.ShapeGeometry(new THREE.Shape(ring)); cg.rotateX(-Math.PI / 2);
    this.coneMesh = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: '#5b2a86', transparent: true, opacity: 0.16, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
    this.coneMesh.position.y = 0.1; this.coneMesh.renderOrder = 2;
    this.coneMesh.visible = this.layers.cone;
    this.scene.add(this.coneMesh);

    // traversed track tube (drawRange reveals it over time) + dashed future line
    const s = sampleTrack(track, 0.5);
    const curve = new THREE.CatmullRomCurve3(s.map((p) => toXZ(p.lon, p.lat).setY(0.16)));
    this.tubeSegments = s.length * 2;
    this.trackTube = new THREE.Mesh(new THREE.TubeGeometry(curve, this.tubeSegments, 0.045, 6, false), new THREE.MeshBasicMaterial({ color: '#5b2a86', depthTest: false, transparent: true }));
    this.trackTube.renderOrder = 4;
    this.scene.add(this.trackTube);
    const fl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(200)), new THREE.LineDashedMaterial({ color: '#5b2a86', dashSize: 0.18, gapSize: 0.12, depthTest: false, transparent: true }));
    fl.computeLineDistances();
    this.trackFuture = fl;
    this.scene.add(fl);

    if (analog) {
      const al = new THREE.Line(new THREE.BufferGeometry().setFromPoints(analog.map((p) => toXZ(p.lon, p.lat).setY(0.13))), new THREE.LineDashedMaterial({ color: '#0b7268', dashSize: 0.1, gapSize: 0.1, depthTest: false, transparent: true }));
      al.computeLineDistances();
      this.analogLine = al;
      this.scene.add(al);
    }
    this.setTime(this.t);
  }

  setTime(t: number) {
    this.t = t;
    if (!this.track.length) return;
    const p = interpolateTrack(this.track, t);
    const pos = toXZ(p.lon, p.lat);
    this.storm.position.set(pos.x, 0, pos.z);
    const scale = 0.55 + (p.wind / 235) * 0.55;
    this.storm.scale.setScalar(scale);
    // tube reveal
    if (this.trackTube) {
      const frac = (t - this.track[0].t) / (this.track[this.track.length - 1].t - this.track[0].t);
      const segs = Math.round(frac * this.tubeSegments);
      this.trackTube.geometry.setDrawRange(0, segs * 6 * 6);
    }
    // highlight provinces inside the damaging-wind radius
    const rWind = windRadiusKm(p.wind) * KM;
    for (const m of this.markers.values()) {
      const d = Math.hypot(m.position.x - pos.x, m.position.z - pos.z);
      const hit = d < rWind;
      (m.material as THREE.MeshStandardMaterial).emissive.set(hit ? '#5b2a86' : '#000000');
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = hit ? 0.6 : 0;
      m.scale.x = m.scale.z = hit ? 1.8 : 1;
    }
  }

  setLabels(items: { id: string; text: string }[]) {
    this.labelObjs.forEach((o) => o.parent?.remove(o));
    this.labelObjs = [];
    for (const it of items) {
      const m = this.markers.get(it.id);
      if (!m) continue;
      const el = document.createElement('div');
      el.className = 'sim-label';
      el.textContent = it.text;
      const o = new CSS2DObject(el);
      o.position.set(m.position.x, m.position.y + m.scale.y + 0.15, m.position.z);
      this.scene.add(o);
      this.labelObjs.push(o);
    }
  }

  setLayers(l: Layers) {
    this.layers = l;
    if (this.coneMesh) this.coneMesh.visible = l.cone;
    this.windArrows.visible = l.wind;
    this.rain.visible = l.rain;
    this.surge.visible = l.surge;
    this.markers.forEach((m) => { m.visible = l.markers; });
  }

  setFollow(f: boolean) { this.follow = f; }

  resetView(instant = false) { this.follow = true; super.resetView(instant); }

  /* ---------------- per frame ---------------- */
  protected frame(dt: number) {
    if (!this.cloud) return; // storm not built yet (first frame during construction)
    const spin = this.reducedMotion ? 0 : dt;
    this.cloud.rotation.z += spin * 0.6;
    this.spiral.rotation.y += spin * 0.9;
    this.windArrows.rotation.y += spin * 1.3;
    if (this.rain.visible && !this.reducedMotion) {
      const a = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < a.count; i++) { let y = a.getY(i) - dt * 1.8; if (y < 0) y += 1.2; a.setY(i, y); }
      a.needsUpdate = true;
    }
    const pulse = this.reducedMotion ? 0.5 : (Math.sin(performance.now() / 500) + 1) / 2;
    (this.surge.material as THREE.MeshBasicMaterial).opacity = 0.15 + pulse * 0.25;

    if (this.follow) {
      // Ease the view toward a point between the storm and the archipelago, so both stay in frame.
      // The camera moves with its target, so the viewing angle stays constant (no jumps).
      const goal = this.storm.position.clone().multiplyScalar(0.6);
      const before = this.controls.target.clone();
      this.controls.target.lerp(goal, 0.04);
      this.camera.position.add(this.controls.target.clone().sub(before));
    }
    this.watchdog(dt);
  }

  /**
   * Performance fallback: if the median frame time exceeds 34 ms (< 30 fps) in two consecutive
   * windows of 90 frames, switch to low quality. Frames from a hidden or throttled tab
   * (dt hits the 0.1 s cap) are ignored, so backgrounding the tab never causes a false drop.
   */
  private slowWindows = 0;
  private watchdog(dt: number) {
    if (this.quality === 'low' || !this.onQualityDrop) return;
    if (document.visibilityState !== 'visible' || dt >= 0.099) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 90) return;
    const s = [...this.frameTimes].sort((a, b) => a - b);
    this.frameTimes = [];
    this.slowWindows = s[45] > 0.034 ? this.slowWindows + 1 : 0;
    if (this.slowWindows >= 2) this.onQualityDrop();
  }
}
