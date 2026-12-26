import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Clock, ease, lerp } from './anim.js';
import { C } from './colors.js';

const FOV = 30;

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(C.bg);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
    this.camera.position.set(0, 4, 30);
    this.scene.add(new THREE.AmbientLight(0xffffff, 2.0));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-4, 9, 12);
    this.scene.add(sun);

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.12, zoomSpeed: 0.6, rotateSpeed: 0.7, maxDistance: 160, minDistance: 2 });
    this.controls.addEventListener('start', () => { this.clock.cancelOwner('camera'); this.controls.enableDamping = true; });
    this.controls.addEventListener('change', () => { this.dirty = true; });

    this.clock = new Clock();
    this.dirty = true;
    this.rect = { x: 0, y: 0, w: 1, h: 1 }; // the part of the window left free by the text
    this.billboards = new Set();
    this.onFrame = null;
    this.ray = new THREE.Raycaster();
    this.last = performance.now();
    const loop = (t) => { requestAnimationFrame(loop); this.tick(t); };
    requestAnimationFrame(loop);
  }

  resize(w, h, rect) {
    this.w = w; this.h = h; this.rect = rect;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
    this.camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    if (this.lastFrame) this.frame({ ...this.lastFrame, dur: 0 });
  }

  // Find the closest camera that keeps all eight corners of a box inside the free area.
  fit([lo, hi], a, e, perPx) {
    const f = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
    const r = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), u = new THREE.Vector3().crossVectors(f, r);
    const pts = [];
    for (let i = 0; i < 8; i++) pts.push(new THREE.Vector3(i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]));
    const c = new THREE.Vector3(...lo).add(new THREE.Vector3(...hi)).multiplyScalar(0.5), q = new THREE.Vector3();
    let dist = 60;
    for (let it = 0; it < 60; it++) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) {
        q.subVectors(p, c);
        const d = Math.max(0.5, dist - q.dot(f)) * perPx, x = q.dot(r) / d, y = q.dot(u) / d;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      c.addScaledVector(r, ((x0 + x1) / 2) * dist * perPx).addScaledVector(u, ((y0 + y1) / 2) * dist * perPx);
      dist *= Math.pow(Math.max((x1 - x0) / this.rect.w, (y1 - y0) / this.rect.h), 0.7);
    }
    return { center: c.toArray(), dist };
  }

  // Move the camera so that a w x h window around `center` fills the free area.
  // az, el: degrees around and above.
  frame(view) {
    this.lastFrame = view;
    const { box, az = 0, el = 0, dur = 1.4, delay = 0 } = view;
    let { center = [0, 0, 0], size = [10, 6] } = view, dist;
    const half = Math.tan((FOV * Math.PI) / 360);
    const perPx = (2 * half) / this.h; // world size of a pixel at distance 1
    const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
    if (box) ({ center, dist } = this.fit(box, a, e, perPx));
    else dist = Math.max(size[0] / (this.rect.w * perPx), size[1] / (this.rect.h * perPx));
    const to = {
      target: new THREE.Vector3(...center),
      sph: new THREE.Spherical(dist, Math.PI / 2 - e, a),
    };
    const fromTarget = this.controls.target.clone();
    const fromSph = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(fromTarget));
    while (to.sph.theta - fromSph.theta > Math.PI) fromSph.theta += 2 * Math.PI;
    while (to.sph.theta - fromSph.theta < -Math.PI) fromSph.theta -= 2 * Math.PI;
    this.clock.cancelOwner('camera');
    const sph = new THREE.Spherical();
    this.controls.enableDamping = false;
    this.controls.update();
    const apply = (k) => {
      this.controls.target.lerpVectors(fromTarget, to.target, k);
      sph.set(Math.exp(lerp(Math.log(fromSph.radius), Math.log(to.sph.radius), k)), lerp(fromSph.phi, to.sph.phi, k), lerp(fromSph.theta, to.sph.theta, k));
      this.camera.position.setFromSpherical(sph).add(this.controls.target);
      this.camera.lookAt(this.controls.target);
      this.dirty = true;
    };
    if (dur <= 0) apply(1);
    else this.clock.play({ owner: 'camera', dur, delay, ease: ease.inOut, run: apply });
  }

  pick(x, y, objects) {
    const p = new THREE.Vector2((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1);
    this.ray.setFromCamera(p, this.camera);
    const hits = this.ray.intersectObjects(objects.filter((o) => o.visible), false);
    return hits.find((h) => !h.object.userData.back) || hits[0] || null; // large surfaces give way to what is on them
  }

  // Where the pointer meets the upright plane at depth z.
  toPlane(x, y, z) {
    this.ray.setFromCamera(new THREE.Vector2((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1), this.camera);
    const { origin: o, direction: d } = this.ray.ray, k = Math.abs(d.z) < 1e-4 ? 0 : (z - o.z) / d.z;
    return [o.x + d.x * k, o.y + d.y * k];
  }

  toScreen(v) {
    const p = v.clone().project(this.camera);
    return [((p.x + 1) / 2) * this.w, ((1 - p.y) / 2) * this.h];
  }

  tick(t) {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    const moving = this.clock.tick(dt);
    if (this.controls.enableDamping) this.controls.update();
    if (this.onFrame?.(dt)) this.dirty = true;
    if (!moving && !this.dirty) return;
    this.dirty = false;
    this.draw();
  }

  draw() {
    for (const b of this.billboards) b.quaternion.copy(this.camera.quaternion);
    this.renderer.render(this.scene, this.camera);
  }
}
