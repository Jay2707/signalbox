// The models of the railway. Every function adds shapes to a kit (painted) and, for windows and lamps, to `glow` (lit at night).
import * as THREE from '../three/three.module.js';
import { Kit, ball, block, cone, dice, drum, gable, pipe, slab, vault } from './kit.js';

const INK = '#1b1e25', STEEL = '#aeb6c1', WOOD = '#a9713f', CREAM = '#f3ead6', BRICK = '#b5432f', STONE = '#9aa3b0', SLATE = '#4b5566';
const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

/** A roof with its cover of snow, or bare outside winter. */
function roof(kit, look, w, h, d, x, y, z, color, ry = 0) {
  kit.add(gable(w, h, d), color, x, y, z, { ry });
  if (look.cover) kit.add(gable(w * 0.94, h * 0.98, d * 0.9), look.cover, x, y + 0.22, z, { ry });
}
const windows = (glow, n, x0, step, y, z, w = 0.55, h = 0.8) => { for (let i = 0; i < n; i++) glow.add(slab(w, h, 0.1), '#fff', x0 + i * step, y, z); glow.lamp(x0 + ((n - 1) * step) / 2, 0.9, z + 0.9, 1.7); };
function lamp(kit, glow, x, z, h = 3.2) {
  kit.add(drum(0.06, 0.09, h, 6), INK, x, 0, z).add(slab(0.7, 0.07, 0.07), INK, x + 0.3, h - 0.05, z);
  glow.add(ball(0.17, 8, 6), '#fff', x + 0.6, h - 0.2, z).lamp(x + 0.6, h - 0.2, z);
}
/** A platform with a pale edge line, benches and lamps. */
function platform(kit, glow, look, len, z, depth = 2.6) {
  const top = look.cover ? '#e9eef5' : '#c9cdd4';
  kit.add(block(len, 0.62, depth, 0.1), '#8d97a5', 0, 0, z).add(block(len - 0.25, 0.12, depth - 0.25, 0.05), top, 0, 0.58, z);
  kit.add(slab(len - 0.5, 0.03, 0.16), '#ffcf1f', 0, 0.7, z + depth / 2 - 0.42);
  lamp(kit, glow, -len / 2 + 1.1, z - depth / 2 + 0.5); lamp(kit, glow, len / 2 - 1.9, z - depth / 2 + 0.5);
}

const STATIONS = {
  agent(kit, glow, look, c) {
    platform(kit, glow, look, 14, -2.6);
    kit.add(block(6.4, 2.7, 2.9, 0.1), CREAM, -0.6, 0.6, -5.2).add(slab(6.6, 0.5, 3.05), c, -0.6, 0.6, -5.2);
    roof(kit, look, 7.2, 1.5, 4.1, -0.6, 3.3, -5.2, SLATE);
    kit.add(slab(0.55, 1.7, 0.55), BRICK, 1.5, 3.6, -5.8).add(block(6.4, 0.16, 1.7, 0.05), c, -0.6, 2.6, -3.3, { rx: 0.16 });
    windows(glow, 4, -3, 1.6, 1.5, -3.72); glow.add(slab(0.8, 1.5, 0.1), '#fff', 5.2, 1.2, -4.7);
    kit.add(block(2.6, 2, 2.2, 0.08), CREAM, 4.4, 0.6, -5.5); roof(kit, look, 3.1, 1, 3, 4.4, 2.6, -5.5, SLATE);
  },
  start(kit, glow, look) { // the post office, where the work comes in
    platform(kit, glow, look, 12, -2.6);
    kit.add(block(5.4, 3, 3, 0.1), '#ffc91f', -1, 0.6, -5.4).add(slab(5.6, 0.5, 3.15), INK, -1, 0.6, -5.4);
    roof(kit, look, 6.2, 1.7, 4.2, -1, 3.6, -5.4, INK);
    windows(glow, 3, -2.7, 1.7, 1.6, -3.85, 0.7, 1);
    [[3, -2.9, 0.75], [3.9, -3.2, 0.6], [3.4, -2.3, 0.5], [4.6, -2.5, 0.7]].forEach(([x, z, s], i) => kit.add(block(s, s, s, 0.04), i % 2 ? '#c98d55' : '#b77a45', x, 0.7, z, { ry: i * 0.5 }));
    kit.add(drum(0.34, 0.34, 1, 12), '#d8281c', -4.9, 0.7, -2.7).add(ball(0.34, 12, 8), '#d8281c', -4.9, 1.7, -2.7);
  },
  output(kit, glow, look, c, crew, ways) { // the terminus, with a train shed over every track and a clock tower
    const wide = Math.max(0, ways - 1) * 2.7, mid = wide / 2;
    for (const z of [-3, 3 + wide]) kit.add(block(13, 0.62, 2.2, 0.1), '#8d97a5', 1, 0, z).add(block(12.8, 0.12, 2, 0.05), look.cover ? '#e9eef5' : '#c9cdd4', 1, 0.58, z);
    for (const x of [-4, -1, 2, 5]) for (const z of [-3.7, 3.7 + wide]) kit.add(slab(0.28, 3.2, 0.28), INK, x, 0.6, z);
    kit.add(vault(10.6, 2.6, 8.4 + wide), '#7f8da0', 0.5, 3.6, mid).add(vault(10.7, 2.3, 7.7 + wide), INK, 0.5, 3.45, mid);
    if (look.cover) kit.add(vault(10.2, 2.7, 7.4 + wide), look.cover, 0.5, 3.75, mid);
    kit.add(block(3.6, 5.4, 9.6, 0.12), BRICK, 8, 0, 0).add(slab(3.8, 0.5, 9.8), CREAM, 8, 0, 0).add(slab(3.8, 0.35, 9.8), CREAM, 8, 5.2, 0);
    roof(kit, look, 9.9, 1.8, 4.2, 8, 5.5, 0, SLATE, Math.PI / 2);
    for (let i = 0; i < 5; i++) { glow.add(slab(0.1, 1.5, 0.8), '#fff', 9.85, 2.4, -3.6 + i * 1.8); glow.add(slab(0.9, 1.6, 0.1), '#fff', 7.1 + (i % 2) * 1.6, 2.3, 4.85); }
    kit.add(block(2.7, 10.4, 2.7, 0.12), BRICK, 8.2, 0, -5.6).add(slab(3, 0.35, 3), CREAM, 8.2, 7.4, -5.6).add(slab(3, 0.3, 3), CREAM, 8.2, 10.3, -5.6);
    kit.add(cone(2.25, 3, 4), look.cover ?? SLATE, 8.2, 10.6, -5.6, { ry: Math.PI / 4 }).add(drum(0.05, 0.05, 1.2, 5), INK, 8.2, 13.5, -5.6);
    lamp(kit, glow, -4.6, 4 + wide); lamp(kit, glow, -4.6, -4);
    glow.lamp(11, 1, 0, 2.4).lamp(8, 1, 6.4, 1.8);
  },
  router(kit, glow, look) { // the signal box: a cabin full of levers above the points
    const x = -1, z = -5;
    kit.add(block(4.4, 2.8, 3, 0.1), BRICK, x, 0, z).add(slab(4.7, 0.25, 3.3), CREAM, x, 2.7, z);
    kit.add(slab(4.5, 0.7, 3.1), '#1f5f46', x, 2.9, z).add(slab(4.4, 1.5, 3), INK, x, 3.6, z).add(slab(4.7, 0.3, 3.3), CREAM, x, 5, z);
    for (let i = 0; i < 5; i++) glow.add(slab(0.7, 1.15, 0.1), '#fff', x - 1.72 + i * 0.86, 3.72, z + 1.52);
    for (let i = 0; i < 3; i++) glow.add(slab(0.1, 1.15, 0.75), '#fff', x + 2.22, 3.72, z - 0.95 + i * 0.95);
    roof(kit, look, 5.4, 1.3, 4.4, x, 5.25, z, SLATE);
    for (let i = 0; i < 9; i++) kit.add(slab(0.5, 0.12, 1), WOOD, x - 2.5 - i * 0.36, 2.6 - i * 0.31, z + 0.9);
    kit.add(slab(0.5, 1.5, 0.5), BRICK, x + 1.4, 5.6, z - 0.8);
    lamp(kit, glow, 3.4, -3.4);
  },
  refine(kit, glow, look, c) { // a workshop with a saw-tooth roof
    platform(kit, glow, look, 14, -2.6);
    kit.add(block(9, 3.3, 5, 0.1), '#c9cfd8', -0.6, 0, -6.8).add(slab(9.2, 0.55, 5.2), c, -0.6, 0.55, -6.8);
    for (let i = 0; i < 3; i++) { const x = -3.6 + i * 3; kit.add(gable(5.1, 1.7, 3), SLATE, x, 3.3, -6.8, { ry: Math.PI / 2 }); if (look.cover) kit.add(gable(4.8, 1.6, 2.6), look.cover, x, 3.55, -6.8, { ry: Math.PI / 2 }); glow.add(slab(1.4, 0.7, 0.1), '#fff', x, 3.5, -4.22); }
    glow.add(slab(2.2, 2.2, 0.1), '#fff', -3, 0.7, -4.28); windows(glow, 3, -0.6, 1.3, 1.5, -4.28, 0.8, 1);
    kit.add(drum(0.42, 0.55, 6.6, 12), BRICK, 3.2, 0, -8.6).add(drum(0.5, 0.5, 0.4, 12), CREAM, 3.2, 5.9, -8.6);
  },
  map(kit, glow, look, c) { // a goods yard: a gantry crane over parallel sidings
    platform(kit, glow, look, 14, -2.6);
    kit.add(block(8.6, 2.6, 3.2, 0.1), '#b9834f', -1.6, 0.6, -5.7); roof(kit, look, 9.4, 1.4, 4.5, -1.6, 3.2, -5.7, SLATE);
    for (let i = 0; i < 3; i++) kit.add(slab(1.7, 1.9, 0.1), c, -4.3 + i * 2.7, 0.7, -4.04);
    for (const x of [3.4, 6]) for (const z of [-7.4, 2.4]) kit.add(slab(0.3, 6, 0.3), '#ffc91f', x, 0, z);
    kit.add(slab(0.4, 0.5, 10.8), '#ffc91f', 3.4, 5.9, -2.5).add(slab(0.4, 0.5, 10.8), '#ffc91f', 6, 5.9, -2.5).add(block(3.2, 0.7, 1.2, 0.08), INK, 4.7, 6.3, -1.6).add(slab(0.06, 2.6, 0.06), INK, 4.7, 3.5, -1.6);
    [['#d8281c', 4.6, 0], ['#0b5bd3', 4.6, 1.35], ['#1f8a4c', 1.9, 0]].forEach(([k, x, y]) => kit.add(block(2.4, 1.3, 1.3, 0.05), k, x, 0.7 + y, -5.6));
  },
  team(kit, glow, look, c, crew) { // a roundhouse: one stall for each member
    const n = Math.max(3, Math.min(6, crew.length)), r = 9.5, cx = 0, cz = -1.2;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (1.5 + (i - (n - 1) / 2) * 0.155), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, ry = -a - Math.PI / 2;
      kit.add(block(4.3, 3.3, 5, 0.1), i % 2 ? '#a83e2c' : BRICK, x, 0, z, { ry });
      if (look.cover) kit.add(block(4.1, 0.35, 4.8, 0.1), look.cover, x, 3.35, z, { ry }); else kit.add(block(4.4, 0.3, 5.1, 0.1), SLATE, x, 3.3, z, { ry });
      const dx = Math.cos(a) * -2.5, dz = Math.sin(a) * -2.5;
      glow.add(slab(2.7, 2.5, 0.12), '#fff', x + dx, 0.1, z + dz, { ry }).lamp(x + dx * 1.4, 0.9, z + dz * 1.4, 1.7);
      kit.add(slab(2.9, 0.4, 0.2), crew[i]?.color ?? c, x + dx * 1.02, 2.65, z + dz * 1.02, { ry });
    }
    kit.add(drum(1, 1.1, 1, 12), CREAM, 7.4, 0, -4.2).add(drum(1.6, 1.6, 2, 14), '#2c6db3', 7.4, 1, -4.2).add(cone(1.8, 1, 14), look.cover ?? SLATE, 7.4, 3, -4.2);
  },
  flow(kit, glow, look) { // another line, under a mountain
    const rnd = dice('mountain');
    for (const [x, z, r, h] of [[0, -2, 11, 13], [-5, -5, 8, 9], [5.6, -4, 8, 8], [1, 3.5, 6.5, 5.5]]) {
      const g = new THREE.ConeGeometry(r, h, 9, 4).translate(0, h / 2, 0), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.2 && p.getY(i) < h - 0.2) p.setXYZ(i, p.getX(i) * (0.85 + rnd() * 0.3), p.getY(i) + (rnd() - 0.5) * 1.2, p.getZ(i) * (0.85 + rnd() * 0.3));
      const f = g.toNonIndexed(); f.computeVertexNormals();
      kit.add(f, '#8e99a8', x, 0, z);
      if (look.cover) { const s = f.clone(), q = s.attributes.position; for (let i = 0; i < q.count; i += 3) if ((q.getY(i) + q.getY(i + 1) + q.getY(i + 2)) / 3 < h * 0.38) for (let k = 0; k < 3; k++) q.setY(i + k, -5); kit.add(s, look.cover, x, 0.16, z); }
    }
    for (const x of [-10.6, 10.6]) kit.add(block(1.2, 4.2, 5, 0.12), STONE, x, 0, 0).add(pipe(1.55, 1.55, 1.3, 20), INK, x, 1.7, 0).add(slab(1.32, 1.7, 3.1), INK, x, 0, 0).add(block(1.5, 0.4, 5.4, 0.08), look.cover ?? STONE, x, 4.15, 0);
  },
};
/** Builds the station of one step, with its middle at the origin and its track along x. */
export function station(kit, glow, look, node, agents, ways) {
  const c = agents[0]?.color ?? '#5b6470';
  (STATIONS[node.type] ?? STATIONS.agent)(kit, glow, look, c, node.type === 'team' ? agents.slice(1) : agents, ways);
}
/** How much of the ground around a station is taken: half its length, and its reach to the back. */
export const FOOT = { agent: [8, 9], start: [7, 9], output: [11, 9], router: [6, 8], refine: [8, 11], map: [8, 9], team: [10, 14], flow: [14, 13], approval: [3, 4] };

const WALLS = ['#a8322a', '#d9a53a', '#e8e2d2', '#48705a', '#c9653c', '#5e7f9f', '#b9483a', '#e3c98d'];
/** One house for each finished run. A run that failed leaves a frame that was never finished. */
export function house(kit, glow, look, id, done) {
  const r = dice(id), w = 2.6 + r() * 1.3, h = 1.7 + r() * 1.1, d = 2.3 + r() * 0.7;
  if (!done) {
    kit.add(block(w, 0.25, d, 0.05), STONE);
    for (const x of [-1, 0, 1]) for (const z of [-1, 1]) kit.add(slab(0.13, h, 0.13), WOOD, (x * w) / 2.15, 0.2, (z * d) / 2.15);
    for (const z of [-1, 1]) kit.add(slab(w, 0.13, 0.13), WOOD, 0, h + 0.15, (z * d) / 2.15);
    kit.add(slab(0.13, 0.13, d), WOOD, w / 2.15, h + 0.15, 0).add(block(0.9, 0.35, 0.6, 0.03), WOOD, w * 0.8, 0, 0.3);
    return;
  }
  const c = WALLS[Math.floor(r() * WALLS.length)], two = r() > 0.6;
  kit.add(block(w, h * (two ? 1.5 : 1), d, 0.06), c);
  roof(kit, look, w + 0.5, 1.2, d + 0.7, 0, h * (two ? 1.5 : 1), 0, SLATE);
  kit.add(slab(0.36, 1.1, 0.36), BRICK, w * 0.26, h * (two ? 1.5 : 1) + 0.4, -d * 0.18);
  for (const x of [-0.28, 0.28]) { glow.add(slab(0.5, 0.6, 0.06), '#fff', x * w, h * 0.42, d / 2 + 0.02); if (two) glow.add(slab(0.5, 0.6, 0.06), '#fff', x * w, h * 0.98, d / 2 + 0.02); }
  glow.add(slab(0.06, 0.6, 0.5), '#fff', w / 2 + 0.02, h * 0.42, 0);
  kit.add(slab(0.5, 0.95, 0.06), INK, 0, 0, d / 2 + 0.03);
  glow.lamp(0, 0.7, d / 2 + 0.5, 1.1);
}

export function pine(kit, look) {
  kit.add(drum(0.13, 0.2, 0.7, 4), '#6b4a32');
  [[1.35, 1.9, 0.45], [1.08, 1.7, 1.4], [0.76, 1.6, 2.3]].forEach(([r, h, y], i) => {
    kit.add(cone(r, h, 7, true), look.pine[i % look.pine.length], 0, y, 0, { ry: i });
    if (look.cover) kit.add(cone(r * 0.78, h * 0.72, 7, true), look.cover, 0, y + h * 0.31, 0, { ry: i });
  });
}
export function leafy(kit, look) {
  kit.add(drum(0.14, 0.2, 1.3, 5), '#6b4a32');
  if (look.leaf) for (const [x, y, z, r] of [[0, 2, 0, 1.15], [0.6, 1.6, 0.3, 0.75], [-0.6, 1.7, -0.2, 0.8]]) kit.add(new THREE.IcosahedronGeometry(r, 1), look.leaf, x, y, z);
  else for (const [rz, ry, y] of [[0.6, 0, 0.9], [-0.7, 1.3, 1.1], [0.5, 2.4, 1.3], [-0.2, 0.4, 1.2]]) kit.add(drum(0.03, 0.08, 1.5, 4), '#7a5a42', 0, y, 0, { rz, ry });
}

const paint = new Map();
/** The agent's letter in a white disc, as painted on its engine. */
function roundel(letter) {
  if (!paint.has(letter)) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
    g.fillStyle = INK; g.font = `800 ${letter.length > 1 ? 74 : 96}px "Sofia Sans", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(letter, 64, 71);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    paint.set(letter, new THREE.MeshLambertMaterial({ map: t, transparent: true }));
  }
  return paint.get(letter);
}

/** The face of the station clock, at the time of the viewer. */
export function clockFace() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  let shown = -1;
  const draw = () => {
    const d = new Date(), m = d.getMinutes();
    if (m === shown) return;
    shown = m;
    const hand = (turn, len, w) => { g.save(); g.translate(64, 64); g.rotate(turn * Math.PI * 2); g.fillStyle = INK; g.fillRect(-w / 2, -len, w, len + 10); g.restore(); };
    g.fillStyle = INK; g.beginPath(); g.arc(64, 64, 63, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.fill();
    for (let i = 0; i < 12; i++) { g.save(); g.translate(64, 64); g.rotate((i * Math.PI) / 6); g.fillStyle = INK; g.fillRect(-3, -52, 6, i % 3 ? 9 : 15); g.restore(); }
    hand((d.getHours() % 12 + m / 60) / 12, 30, 9); hand(m / 60, 45, 6);
    t.needsUpdate = true;
  };
  draw();
  return { material: new THREE.MeshBasicMaterial({ map: t, transparent: true }), draw };
}
export const CLOCK = new THREE.CircleGeometry(1.02, 28);

const bodies = new Map();
const body = (key, make) => {
  if (!bodies.has(key)) { const kit = new Kit(), glow = new Kit(); make(kit, glow); bodies.set(key, [kit.geometry(), glow.pos.length ? glow.geometry() : null]); }
  return bodies.get(key);
};
const DISC = new THREE.CircleGeometry(0.52, 24);

/** An engine in its agent's colour. Its middle is at the origin and it faces +x. */
export function engine(mats, color, letter) {
  const g = new THREE.Group();
  const [shell, lights] = body(`engine${color}`, (k, glow) => {
    const dark = shade(color, 0.72);
    k.add(block(4.9, 0.34, 1.34, 0.06), INK, 0, 0.62, 0).add(block(0.3, 0.5, 1.7, 0.05), '#d8281c', 2.5, 0.55, 0).add(block(0.3, 0.5, 1.7, 0.05), '#d8281c', -2.45, 0.55, 0);
    for (const x of [2.72, -2.68]) for (const z of [-0.5, 0.5]) k.add(pipe(0.17, 0.17, 0.2, 10), STEEL, x, 0.82, z);
    k.add(block(3.3, 0.16, 1.8, 0.04), dark, 0.75, 0.98, 0).add(slab(3.32, 0.05, 1.83), '#fff', 0.75, 1.02, 0);
    k.add(pipe(0.74, 0.74, 2.7), color, 0.75, 1.92, 0).add(pipe(0.77, 0.77, 0.62), INK, 2.2, 1.92, 0).add(pipe(0.6, 0.6, 0.12), STEEL, 2.54, 1.92, 0);
    for (const x of [-0.1, 0.75, 1.55]) k.add(pipe(0.76, 0.76, 0.09), '#e9c46a', x, 1.92, 0);
    k.add(drum(0.24, 0.2, 0.8, 12), INK, 2.15, 2.55, 0).add(drum(0.32, 0.26, 0.16, 12), INK, 2.15, 3.28, 0).add(ball(0.32), '#e9c46a', 0.95, 2.62, 0).add(ball(0.24), '#e9c46a', 0.05, 2.62, 0);
    k.add(block(1.55, 1.9, 1.86, 0.08), color, -1.45, 0.98, 0).add(slab(1.58, 0.07, 1.89), '#fff', -1.45, 1.36, 0).add(block(1.95, 0.18, 2.1, 0.06), INK, -1.5, 2.92, 0);
    for (const z of [-0.97, 0.97]) k.add(slab(1.7, 0.09, 0.09), STEEL, 0.2, 0.5, z);
    glow.add(ball(0.19, 10, 8), '#fff', 2.62, 2.75, 0).add(slab(0.05, 0.6, 1.2), '#fff', -0.66, 2.15, 0).add(slab(0.7, 0.55, 0.05), '#fff', -1.45, 2.25, 0.93).add(slab(0.7, 0.55, 0.05), '#fff', -1.45, 2.25, -0.93);
  });
  const m = new THREE.Mesh(shell, mats.paint); m.castShadow = true; m.receiveShadow = true;
  g.add(m, new THREE.Mesh(lights, mats.glow));
  const [axle] = body('axle', k => { for (const z of [-0.86, 0.86]) { k.add(drum(0.45, 0.45, 0.16, 16), INK, 0, 0, z - 0.08, { rx: Math.PI / 2 }).add(drum(0.33, 0.33, 0.2, 5), '#c33a2c', 0, 0, z - 0.1, { rx: Math.PI / 2 }); } });
  g.userData.wheels = [1.5, 0.35, -0.8, -1.9].map(x => { const w = new THREE.Mesh(axle, mats.paint); w.position.set(x, 0.45, 0); g.add(w); return w; });
  for (const side of [1, -1]) { const d = new THREE.Mesh(DISC, roundel(letter)); d.position.set(-1.45, 1.72, 0.945 * side); if (side < 0) d.rotation.y = Math.PI; d.scale.setScalar(0.62); g.add(d); }
  return g;
}

/** A goods wagon. `userData.load(n)` puts 0 to 1 of its cargo on it. */
export function wagon(mats, color, seed = 0) {
  const g = new THREE.Group();
  const [shell] = body(`wagon${color}`, k => {
    k.add(block(3.4, 0.24, 1.3, 0.05), INK, 0, 0.62, 0).add(block(3.4, 0.62, 1.74, 0.06), color, 0, 0.84, 0).add(slab(3.42, 0.06, 1.77), '#fff', 0, 1.3, 0).add(slab(3.1, 0.1, 1.45), shade(color, 0.5), 0, 1.4, 0);
    for (const x of [-1.1, 1.1]) for (const z of [-0.8, 0.8]) k.add(drum(0.34, 0.34, 0.16, 12), INK, x, 0.36, z - 0.08, { rx: Math.PI / 2 });
    for (const x of [-1.85, 1.85]) k.add(slab(0.4, 0.12, 0.14), INK, x, 0.62, 0);
  });
  const m = new THREE.Mesh(shell, mats.paint); m.castShadow = true; m.receiveShadow = true; g.add(m);
  const rnd = dice(`cargo${seed}`);
  const boxes = [[-1, 0.33], [0.05, -0.3], [1.05, 0.28], [-0.95, -0.38], [0.1, 0.42], [1, -0.42], [-0.45, 0, 1], [0.6, 0.02, 1]].map(([x, z, up = 0], i) => {
    const s = 0.62 + rnd() * 0.14, [geo] = body(`crate${i % 3}`, k => k.add(block(0.78, 0.68, 0.66, 0.04), ['#c98d55', '#b77a45', '#dca86c'][i % 3]).add(slab(0.8, 0.06, 0.68), '#8d5a30', 0, 0.32, 0));
    const b = new THREE.Mesh(geo, mats.paint); b.castShadow = true; b.position.set(x, 1.46 + up * 0.6, z); b.rotation.y = (rnd() - 0.5) * 0.5; b.userData.s = s / 0.66; g.add(b);
    return b;
  });
  g.userData.load = n => boxes.forEach((b, i) => { const k = Math.max(0, Math.min(1, n * boxes.length - i)); b.visible = k > 0.02; b.scale.setScalar(Math.max(0.001, k * b.userData.s)); });
  g.userData.load(0);
  return g;
}

/** A semaphore signal. `userData.arm` turns between stop (0) and clear, `userData.lamp` is its light. */
export function semaphore(mats) {
  const g = new THREE.Group();
  const [mast] = body('mast', k => {
    k.add(block(1.3, 0.5, 1.3, 0.08), STONE).add(slab(0.34, 9.4, 0.34), '#fff', 0, 0.4, 0).add(slab(0.4, 1.4, 0.4), INK, 0, 0.4, 0).add(ball(0.26), '#d8281c', 0, 9.95, 0);
    for (let i = 0; i < 16; i++) k.add(slab(0.62, 0.05, 0.08), INK, 0, 1.4 + i * 0.5, -0.24);
    k.add(block(1.5, 0.1, 1.1, 0.04), INK, 0, 7.2, -0.5);
  });
  const m = new THREE.Mesh(mast, mats.paint); m.castShadow = true; g.add(m);
  const arm = new THREE.Group(); arm.position.set(0, 8.7, 0.3);
  const [blade] = body('blade', k => k.add(block(3.7, 0.86, 0.12, 0.04), '#d8281c', -1.95, -0.43, 0).add(slab(0.42, 0.88, 0.16), '#fff', -3, -0.44, 0).add(block(1.1, 1, 0.14, 0.05), INK, 0.35, -0.5, 0));
  const b = new THREE.Mesh(blade, mats.paint); b.castShadow = true; arm.add(b); g.add(arm);
  const lamp = new THREE.Mesh(ball(0.34, 14, 10), new THREE.MeshBasicMaterial({ color: '#ff3b2a' })); lamp.position.set(0.45, 8.7, 0.62); g.add(lamp);
  g.userData = { arm, lamp };
  return g;
}
