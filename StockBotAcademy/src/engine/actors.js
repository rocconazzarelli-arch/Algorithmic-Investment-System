import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { ease, lerp } from './anim.js';
import { C } from './colors.js';

const FONT = '"StockBotSerif", "KaTeX_Main", "Times New Roman", serif';
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 16).translate(0, 0.5, 0);
const unitCone = new THREE.ConeGeometry(1, 1, 20).translate(0, 0.5, 0);
export const unitSphere = new THREE.SphereGeometry(1, 20, 14);
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), DIR = new THREE.Vector3();
const keep = new Set([unitBox, unitCyl, unitCone, unitSphere]);

export function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose();
    if (o.material) { o.material.map?.dispose(); o.material.dispose(); }
    if (o.isInstancedMesh) o.dispose();
  });
}

// Many boxes, each with its own place, size and colour, all animatable.
export class Cells extends THREE.InstancedMesh {
  constructor(stage, n, { geometry = unitBox, lit = true, opacity = 1 } = {}) {
    const Mat = lit ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
    super(geometry, new Mat({ transparent: opacity < 1, opacity }), n);
    this.stage = stage;
    this.n = n;
    this.a = new Float32Array(n * 9); // x y z  sx sy sz  r g b
    this.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    this.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.frustumCulled = false;
  }

  put(i, x, y, z, sx, sy, sz, color) {
    const o = i * 9, a = this.a;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = sx; a[o + 4] = sy; a[o + 5] = sz;
    a[o + 6] = color.r; a[o + 7] = color.g; a[o + 8] = color.b;
  }

  flush() {
    const { a, n } = this, m = this.instanceMatrix.array, c = this.instanceColor.array;
    for (let i = 0; i < n; i++) {
      const o = i * 9, j = i * 16;
      m[j] = a[o + 3]; m[j + 5] = a[o + 4]; m[j + 10] = a[o + 5]; m[j + 15] = 1;
      m[j + 12] = a[o]; m[j + 13] = a[o + 1]; m[j + 14] = a[o + 2];
      c[i * 3] = a[o + 6]; c[i * 3 + 1] = a[o + 7]; c[i * 3 + 2] = a[o + 8];
    }
    this.instanceMatrix.needsUpdate = true;
    this.instanceColor.needsUpdate = true;
    this.boundingSphere = null;
    this.stage.dirty = true;
    return this;
  }

  // layout(i, put) writes the target; every cell glides there, optionally one after another.
  to(layout, { dur = 0.9, stagger = null, delay = 0, owner, done, ease: e = ease.inOut } = {}) {
    if (this.job) this.stage.clock.cancel(this.job);
    const from = this.a.slice();
    for (let i = 0; i < this.n; i++) layout(i, (...v) => this.put(i, ...v));
    const target = this.a.slice();
    if (dur <= 0) { this.flush(); done?.(); return this; }
    this.a.set(from);
    let maxD = 0;
    const d = stagger ? Float32Array.from({ length: this.n }, (_, i) => { const s = stagger(i); maxD = Math.max(maxD, s); return s; }) : null;
    const total = dur + maxD;
    this.job = this.stage.clock.play({
      owner, dur: total, delay, ease: ease.linear, done,
      run: (k) => {
        const t = k * total;
        for (let i = 0; i < this.n; i++) {
          const q = e(Math.min(1, Math.max(0, (t - (d ? d[i] : 0)) / dur)));
          for (let o = i * 9, end = o + 9; o < end; o++) this.a[o] = from[o] + (target[o] - from[o]) * q;
        }
        this.flush();
      },
    });
    return this;
  }
}

// Flat text that lives in the scene. `size` is the height of a capital line in world units.
export class Text3 extends THREE.Mesh {
  constructor(stage, text, { size = 0.4, color = C.ink, align = 'center', max = Infinity, weight = 400, opacity = 1, italic = false, mono = false, billboard = false, overlay = false, box = null } = {}) {
    super(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity, depthWrite: false, depthTest: !overlay, toneMapped: false, side: THREE.DoubleSide }));
    this.stage = stage;
    this.o = { size, align, max, weight, italic, mono, box };
    this.renderOrder = 10;
    this.color = color;
    this.setText(text);
    if (billboard) { this.billboard = true; stage.billboards.add(this); }
  }

  setText(text, color = this.color) {
    if (text === this.text && color === this.color) return this;
    this.text = text; this.color = color;
    const { size, align, max, weight, italic, mono } = this.o;
    const px = 72, pad = 8;
    const cv = document.createElement('canvas'), g = cv.getContext('2d');
    const font = `${italic ? 'italic ' : ''}${weight} ${px}px ${mono ? 'ui-monospace, Menlo, monospace' : FONT}`;
    g.font = font;
    const rows = String(text).split('\n'), wide = rows.map((r) => g.measureText(r).width), step = px * 1.12;
    const w = Math.max(2, Math.ceil(Math.max(...wide)) + pad * 2), h = Math.ceil(px * 1.35 + step * (rows.length - 1));
    cv.width = w; cv.height = h;
    g.font = font; g.fillStyle = color; g.textBaseline = 'alphabetic';
    rows.forEach((r, i) => g.fillText(r, align === 'left' ? pad : align === 'right' ? w - pad - wide[i] : (w - wide[i]) / 2, px + step * i));
    this.material.map?.dispose();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.material.map = tex;
    this.material.needsUpdate = true;
    let sc = size / px;
    if (w * sc > max) sc = max / w;
    const W = w * sc, H2 = h * sc;
    this.geometry.dispose();
    this.geometry = new THREE.PlaneGeometry(W, H2);
    const dx = align === 'left' ? W / 2 : align === 'right' ? -W / 2 : 0;
    this.geometry.translate(dx, 0, 0);
    this.width = W;
    this.stage.dirty = true;
    return this;
  }

  at(x, y, z) { this.position.set(x, y, z); this.stage.dirty = true; return this; }
}

// Fade any object (or group) by scaling the opacity of its materials.
export function setOpacity(obj, o) {
  obj.traverse((m) => {
    if (!m.material) return;
    const mat = m.material;
    if (mat.userData.base === undefined) { mat.userData.base = mat.opacity; mat.userData.clear = mat.transparent; }
    mat.opacity = mat.userData.base * o;
    const tr = mat.userData.clear || o < 1;
    if (mat.transparent !== tr) { mat.transparent = tr; mat.needsUpdate = true; }
  });
  obj.userData.o = o;
  obj.visible = o > 0.002;
}

export function fade(stage, obj, to, { dur = 0.6, delay = 0, owner } = {}) {
  if (!obj) return;
  if (obj.userData.fade) stage.clock.cancel(obj.userData.fade);
  const from = obj.userData.o ?? (obj.visible ? 1 : 0);
  if (Math.abs(from - to) < 1e-3) { setOpacity(obj, to); stage.dirty = true; return; }
  if (dur <= 0) { setOpacity(obj, to); stage.dirty = true; return; }
  obj.userData.fade = stage.clock.play({ owner, dur, delay, run: (k) => setOpacity(obj, lerp(from, to, k)) });
}

export function move(stage, obj, to, { dur = 0.9, delay = 0, owner, ease: e } = {}) {
  if (obj.userData.move) stage.clock.cancel(obj.userData.move);
  const a = obj.position.clone(), b = new THREE.Vector3(...to);
  if (dur <= 0) { obj.position.copy(b); stage.dirty = true; return; }
  obj.userData.move = stage.clock.play({ owner, dur, delay, ease: e, run: (k) => obj.position.lerpVectors(a, b, k) });
}

// A solid arrow whose tail and tip can glide.
export class Arrow3 extends THREE.Group {
  constructor(stage, { color = C.ink, radius = 0.04, head = 0.3, opacity = 1, lit = false } = {}) {
    super();
    this.stage = stage;
    const Mat = lit ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
    const mat = new Mat({ color, transparent: opacity < 1, opacity });
    this.shaft = new THREE.Mesh(unitCyl, mat);
    this.tip = new THREE.Mesh(unitCone, mat);
    this.add(this.shaft, this.tip);
    this.r = radius; this.headLen = head;
    this.from = new THREE.Vector3(); this.to_ = new THREE.Vector3(0, 1, 0);
    this.set(this.from, this.to_);
  }

  set(a, b) {
    this.from.copy(a); this.to_.copy(b);
    DIR.subVectors(b, a);
    const len = DIR.length();
    this.shaft.visible = this.tip.visible = len > 1e-3;
    if (len <= 1e-3) return this;
    DIR.divideScalar(len);
    this.quaternion.setFromUnitVectors(UP, DIR);
    this.position.copy(a);
    const h = Math.min(this.headLen, len * 0.45);
    this.shaft.scale.set(this.r, len - h * 0.9, this.r);
    this.tip.scale.set(h * 0.36, h, h * 0.36);
    this.tip.position.set(0, len - h, 0);
    this.stage.dirty = true;
    return this;
  }

  glide(a, b, { dur = 0.9, delay = 0, owner } = {}) {
    if (this.job) this.stage.clock.cancel(this.job);
    const fa = this.from.clone(), fb = this.to_.clone();
    a = a.clone(); b = b.clone();
    if (dur <= 0) return this.set(a, b);
    const x = new THREE.Vector3(), y = new THREE.Vector3();
    this.job = this.stage.clock.play({ owner, dur, delay, run: (k) => this.set(x.lerpVectors(fa, a, k), y.lerpVectors(fb, b, k)) });
    return this;
  }
}

// Screen-space lines with real thickness. segments: flat [x,y,z, x,y,z, ...] pairs.
export class FatLines extends LineSegments2 {
  constructor(stage, positions, { color = C.ink, width = 2, opacity = 1, colors = null, depthTest = true } = {}) {
    const g = new LineSegmentsGeometry();
    g.setPositions(positions);
    if (colors) g.setColors(colors);
    const m = new LineMaterial({ color: colors ? 0xffffff : color, linewidth: width, transparent: true, opacity, vertexColors: !!colors, depthWrite: false, depthTest });
    m.toneMapped = false;
    super(g, m);
    this.stage = stage;
    this.frustumCulled = false;
  }
}

export const polyline = (pts) => {
  const out = [];
  for (let i = 1; i < pts.length; i++) out.push(...pts[i - 1], ...pts[i]);
  return out;
};

// An arch from a to b, bulging along `up`.
export function arch(a, b, height, n = 28, axis = [0, 1, 0]) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, h = 4 * t * (1 - t) * height;
    pts.push([lerp(a[0], b[0], t) + axis[0] * h, lerp(a[1], b[1], t) + axis[1] * h, lerp(a[2], b[2], t) + axis[2] * h]);
  }
  return polyline(pts);
}

// A picture of a matrix: one texel per number, hard edges.
export function heat(stage, w, h, fill, { width = 1, height = 1, opacity = 1 } = {}) {
  const data = new Uint8Array(w * h * 4), col = new THREE.Color(), rgb = { r: 0, g: 0, b: 0 };
  const paint = (f) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const a = f(x, y, col);
      col.getRGB(rgb, THREE.SRGBColorSpace);
      const o = ((h - 1 - y) * w + x) * 4;
      data[o] = rgb.r * 255; data[o + 1] = rgb.g * 255; data[o + 2] = rgb.b * 255;
      data[o + 3] = a === undefined ? 255 : a * 255;
    }
  };
  paint(fill);
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, side: THREE.DoubleSide, toneMapped: false }));
  mesh.repaint = (f) => { paint(f); tex.needsUpdate = true; stage.dirty = true; };
  return mesh;
}

export { THREE };

// Dim one actor inside a part, respecting the opacity of the part itself.
export function dim(stage, obj, to, { dur = 0.4, delay = 0, owner } = {}) {
  const mats = [];
  obj.traverse((m) => { if (m.material) mats.push(m.material); });
  const outer = () => { for (let p = obj.parent; p; p = p.parent) if (p.userData.o !== undefined) return p.userData.o; return 1; };
  for (const m of mats) if (m.userData.base === undefined) { m.userData.base = m.opacity; m.userData.clear = m.transparent; }
  const from = mats.map((m) => m.userData.base);
  if (obj.userData.dim) stage.clock.cancel(obj.userData.dim);
  const run = (k) => {
    const o = outer();
    mats.forEach((m, i) => {
      m.userData.base = lerp(from[i], to, k);
      if (!m.userData.clear) { m.userData.clear = true; m.needsUpdate = true; }
      m.transparent = true;
      m.opacity = m.userData.base * o;
    });
    obj.visible = mats[0].userData.base > 0.002; // the part around it hides itself
    stage.dirty = true;
  };
  if (dur <= 0) return run(1);
  obj.userData.dim = stage.clock.play({ owner, dur, delay, run });
}

// A line through points that can be redrawn, glide to another shape, or be drawn from left to right.
export class Curve extends FatLines {
  constructor(stage, pts, o) { super(stage, polyline(pts), o); this.pts = pts.map((p) => [...p]); }

  set(pts) {
    this.pts = pts;
    const buf = this.geometry.attributes.instanceStart.data, a = buf.array;
    for (let i = 1, o = 0; i < pts.length; i++) for (const p of [pts[i - 1], pts[i]]) { a[o++] = p[0]; a[o++] = p[1]; a[o++] = p[2]; }
    buf.needsUpdate = true;
    this.stage.dirty = true;
    return this;
  }

  to(pts, { dur = 0.9, delay = 0, owner, ease: e } = {}) {
    if (this.job) this.stage.clock.cancel(this.job);
    if (dur <= 0) return this.set(pts);
    const from = this.pts;
    this.job = this.stage.clock.play({ owner, dur, delay, ease: e, run: (k) => this.set(pts.map((p, i) => [lerp(from[i][0], p[0], k), lerp(from[i][1], p[1], k), lerp(from[i][2], p[2], k)])) });
    return this;
  }

  // Show only the first `k` of the line, 0..1.
  cut(k) { this.geometry.instanceCount = Math.round((this.pts.length - 1) * k); this.stage.dirty = true; return this; }
  draw({ dur = 1.4, delay = 0, owner, ease: e } = {}) { this.cut(0); this.stage.clock.play({ owner, dur, delay, ease: e, run: (k) => this.cut(k) }); return this; }
}

// The surface between two lines with the same number of points.
export class Band extends THREE.Mesh {
  constructor(stage, n, { color = C.ink, opacity = 0.2 } = {}) {
    const g = new THREE.BufferGeometry(), index = [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    for (let i = 0; i < n - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setIndex(index);
    super(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
    this.stage = stage; this.frustumCulled = false;
  }

  set(a, b) {
    const p = this.geometry.attributes.position;
    for (let i = 0; i < a.length; i++) { p.setXYZ(i * 2, ...a[i]); p.setXYZ(i * 2 + 1, ...b[i]); }
    p.needsUpdate = true;
    this.geometry.setDrawRange(0, (a.length - 1) * 6);
    this.stage.dirty = true;
    return this;
  }
}
