// Building blocks for the 3D railway: shapes with a colour per vertex, collected into as few meshes as possible.
import * as THREE from '../three/three.module.js';

export const X = 0.125, Z = 0.115; // world units for each pixel of a workflow drawing

const cache = new Map();
const cached = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

/** A block with chamfered edges, standing on y = 0. The chamfers catch the light and keep small models from looking like bare boxes. */
export const block = (w, h, d, b = 0.08) => cached(`b${w},${h},${d},${b}`, () => {
  b = Math.min(b, w / 2.2, h / 2.2, d / 2.2);
  const s = new THREE.Shape();
  const x = w / 2 - b, y = h - 2 * b;
  s.moveTo(-x, 0); s.lineTo(x, 0); s.lineTo(x, y); s.lineTo(-x, y); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 1, steps: 1 });
  g.translate(0, b, -(d / 2 - b));
  return g;
});
/** A block without a chamfer, for things too small or too many to need one. */
export const slab = (w, h, d) => cached(`s${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0));
export const drum = (r1, r2, h, n = 16) => cached(`d${r1},${r2},${h},${n}`, () => new THREE.CylinderGeometry(r1, r2, h, n).translate(0, h / 2, 0));
/** A drum lying along x. */
export const pipe = (r1, r2, l, n = 18) => cached(`p${r1},${r2},${l},${n}`, () => new THREE.CylinderGeometry(r1, r2, l, n).rotateZ(-Math.PI / 2));
export const ball = (r, w = 14, h = 10) => cached(`o${r},${w}`, () => new THREE.SphereGeometry(r, w, h));
export const cone = (r, h, n = 7, open = false) => cached(`c${r},${h},${n},${open}`, () => new THREE.ConeGeometry(r, h, n, 1, open).translate(0, h / 2, 0));
/** A gable roof: a triangle along x, or a half-round one. */
export const gable = (w, h, d) => cached(`g${w},${h},${d}`, () => {
  const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
});
export const vault = (w, h, d) => cached(`v${w},${h},${d}`, () => {
  const s = new THREE.Shape();
  s.moveTo(-d / 2, 0);
  for (let i = 1; i <= 14; i++) { const a = Math.PI - (Math.PI * i) / 14; s.lineTo((Math.cos(a) * d) / 2, Math.sin(a) * h); }
  return new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
});

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color(), N = new THREE.Matrix3(), V = new THREE.Vector3();

/** Collects shapes and turns them into one mesh. `at` moves everything that is added after it. */
export class Kit {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.lamps = []; this.base = new THREE.Matrix4(); }
  at(x = 0, y = 0, z = 0, ry = 0, s = 1) { this.base.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, ry, 0)), S.setScalar(s)); return this; }
  add(geometry, color, x = 0, y = 0, z = 0, { rx = 0, ry = 0, rz = 0, s = 1 } = {}) {
    const g = geometry.index ? cached(geometry, () => geometry.toNonIndexed()) : geometry;
    M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.setScalar(s)).premultiply(this.base);
    N.getNormalMatrix(M);
    C.set(color);
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      V.fromBufferAttribute(p, i).applyMatrix4(M); this.pos.push(V.x, V.y, V.z);
      V.fromBufferAttribute(n, i).applyMatrix3(N).normalize(); this.nor.push(V.x, V.y, V.z);
      this.col.push(C.r, C.g, C.b);
    }
    return this;
  }
  /** Remembers a light, so that it can glow at night. */
  lamp(x, y, z, size = 1) { const p = new THREE.Vector3(x, y, z).applyMatrix4(this.base); this.lamps.push([p.x, p.y, p.z, size]); return this; }
  /** Drags a flat profile [[side, up], …] along points {x, z} on the ground. */
  sweep(points, profile, color, y = 0) {
    C.set(color);
    const rows = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      return profile.map(([side, up]) => [p.x + nx * side, y + up, p.z + nz * side]);
    });
    for (let i = 1; i < rows.length; i++) for (let k = 1; k < profile.length; k++) {
      const [a, b, c, d] = [rows[i - 1][k - 1], rows[i][k - 1], rows[i][k], rows[i - 1][k]];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
      V.set(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]).normalize();
      for (const q of [a, b, c, a, c, d]) { this.pos.push(...q); this.nor.push(V.x, V.y, V.z); this.col.push(C.r, C.g, C.b); }
    }
    return this;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
  mesh(material, { cast = true, receive = true } = {}) {
    const m = new THREE.Mesh(this.geometry(), material);
    m.castShadow = cast; m.receiveShadow = receive;
    return m;
  }
}

/** The same numbers for the same text, so that a house or a tree looks the same every time. */
export function dice(text) {
  let h = 1779033703 ^ String(text).length;
  for (const c of String(text)) h = Math.imul(h ^ c.charCodeAt(0), 3432918353), h = (h << 13) | (h >>> 19);
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const ease = t => t * t * (3 - 2 * t);
/** Smooth noise between 0 and 1. */
export function noise(x, y) {
  const a = Math.floor(x), b = Math.floor(y), u = ease(x - a), v = ease(y - b);
  return (hash(a, b) * (1 - u) + hash(a + 1, b) * u) * (1 - v) + (hash(a, b + 1) * (1 - u) + hash(a + 1, b + 1) * u) * v;
}
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** A rail line on the ground that can be asked for the place and heading at any distance along it. */
export class Path {
  constructor(corners, r = 5) {
    const pts = [corners[0]];
    for (let i = 1; i < corners.length - 1; i++) {
      const p = corners[i], cut = q => { const l = Math.hypot(q.x - p.x, q.z - p.z) || 1, k = Math.min(r, l / 2) / l; return { x: p.x + (q.x - p.x) * k, z: p.z + (q.z - p.z) * k }; };
      const a = cut(corners[i - 1]), b = cut(corners[i + 1]);
      for (let t = 0; t <= 1; t += 1 / 8) pts.push({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * p.x + t * t * b.x, z: (1 - t) ** 2 * a.z + 2 * (1 - t) * t * p.z + t * t * b.z });
    }
    pts.push(corners.at(-1));
    this.points = pts.filter((p, i) => !i || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 0.01);
    this.far = [0];
    for (let i = 1; i < this.points.length; i++) this.far.push(this.far[i - 1] + Math.hypot(this.points[i].x - this.points[i - 1].x, this.points[i].z - this.points[i - 1].z));
    this.length = this.far.at(-1);
  }
  /** Beyond either end the line runs on straight, which is where trains stand inside a station. */
  at(s) {
    let i = 1;
    while (i < this.points.length - 1 && this.far[i] < s) i++;
    const a = this.points[i - 1], b = this.points[i], l = this.far[i] - this.far[i - 1] || 1, k = (s - this.far[i - 1]) / l;
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l };
  }
}
