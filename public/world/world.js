// The landscape around the lines: ground, trees, weather, light and the camera. Draws only while something moves.
import * as THREE from '../three/three.module.js';
import { Kit, clamp, dice, noise, slab } from './kit.js';
import { Line } from './line.js';
import { clockFace, engine, leafy, pine } from './models.js';

const SEASONS = {
  winter: { ground: '#f3f7fc', dip: '#dde8f5', cover: '#fbfdff', pine: ['#1d5243', '#23604d', '#2a6c57'], leaf: null, ballast: '#b3bdca', sleeper: '#5a4638', water: '#bfe0f3', shore: '#dfeaf5', flakes: '#ffffff', fall: 1 },
  spring: { ground: '#b9d978', dip: '#9cc766', cover: null, pine: ['#27664c', '#2f7657', '#3a8562'], leaf: '#f4b6cb', ballast: '#c9c3b6', sleeper: '#6b5442', water: '#4fa9d8', shore: '#e4d9ae', flakes: '#ffd3e0', fall: 0.35 },
  summer: { ground: '#a5cd62', dip: '#8bbb55', cover: null, pine: ['#22603f', '#2b704b', '#368056'], leaf: '#5fa443', ballast: '#cfc8b8', sleeper: '#6b5442', water: '#4fa9d8', shore: '#e4d9ae', flakes: null, fall: 0 },
  autumn: { ground: '#d8bf72', dip: '#c4a75f', cover: null, pine: ['#2b5b45', '#346a50', '#3f785b'], leaf: '#e0752b', ballast: '#c9c3b6', sleeper: '#6b5442', water: '#4c98c4', shore: '#e0cd98', flakes: '#d9692a', fall: 0.4 },
};
const LIGHT = {
  day: { sky: '#dfeaf6', sun: '#ffe2b8', sunI: 3.5, top: '#9fc2f7', under: '#dfe8f5', ambI: 1.8, glass: '#44566e', lit: 0 },
  night: { sky: '#101a35', sun: '#b9ccff', sunI: 1.15, top: '#6286d2', under: '#33426f', ambI: 1.02, glass: '#ffca6b', lit: 1 },
};
const YARD = { x: -190, z: 0, gap: 8.4 };
const LENS = 17;

export function createWorld(canvas, { agentOf, pins = new Map(), onPick, onHover, onError }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(LENS, 1, 5, 2400);
  const sun = new THREE.DirectionalLight(), air = new THREE.HemisphereLight();
  sun.castShadow = true; sun.shadow.mapSize.set(3072, 3072); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.5;
  scene.add(sun, sun.target, air);
  scene.fog = new THREE.Fog('#fff', 100, 1000);
  const mats = {
    paint: new THREE.MeshLambertMaterial({ vertexColors: true }),
    glow: new THREE.MeshLambertMaterial({ color: '#44566e' }),
    ground: new THREE.MeshLambertMaterial({ vertexColors: true }),
  };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const world = { scene, mats, agentOf, clock: clockFace(), look: SEASONS.winter, puff, set, resize, pins, dispose, zoom, home, wake, ride: null };
  let lines = new Map(), yard = null, land = [], layoutKey = '', want = null, night = false;
  let size = { w: 1, h: 1 }, inset = { l: 0, t: 0, r: 0, b: 0 };

  // ---- Smoke and weather ----
  const PUFFS = 220, puffs = [], cloud = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ color: '#fff', emissive: '#fff', emissiveIntensity: 0.25 }), PUFFS);
  cloud.frustumCulled = false; cloud.castShadow = false; scene.add(cloud);
  let nextPuff = 0, breath = 0;
  const spot = new THREE.Vector3();
  function puff(car, rate, dt, strength) {
    if (still.matches || Math.random() > rate * dt * 9) return;
    car.localToWorld(spot.set(2.15, 3.5, 0));
    puffs[nextPuff] = { x: spot.x, y: spot.y, z: spot.z, vx: (Math.random() - 0.7) * 0.9, vy: 2.2 + Math.random() * strength, vz: (Math.random() - 0.5) * 0.7, age: 0, life: 1.7 + Math.random() * 1.1, r: 0.5 + Math.random() * 0.42 * strength, turn: Math.random() * 6 };
    nextPuff = (nextPuff + 1) % PUFFS;
  }
  const o = new THREE.Object3D();
  function drift(dt) {
    let any = false;
    for (let i = 0; i < PUFFS; i++) {
      const p = puffs[i];
      if (p && p.age < p.life) {
        p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vy *= 1 - dt * 0.5;
        const k = p.age / p.life;
        o.position.set(p.x, p.y, p.z); o.rotation.set(p.turn, p.turn + k, 0); o.scale.setScalar(Math.max(0.001, p.r * (0.45 + 1.5 * k) * Math.min(1, (1 - k) * 2.4)));
        any = true;
      } else { o.position.set(0, -50, 0); o.scale.setScalar(0.001); }
      o.updateMatrix(); cloud.setMatrixAt(i, o.matrix);
    }
    cloud.instanceMatrix.needsUpdate = true;
    return any;
  }
  const FLAKES = 1100, sky = new Float32Array(FLAKES * 3), speed = new Float32Array(FLAKES);
  for (let i = 0; i < FLAKES; i++) { sky.set([Math.random() * 170, Math.random() * 70, Math.random() * 130], i * 3); speed[i] = 2.4 + Math.random() * 2.6; }
  const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, '#fff'); r.addColorStop(0.5, 'rgba(255,255,255,.75)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); })();
  const flakes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(FLAKES * 3), 3)), new THREE.PointsMaterial({ size: 0.55, map: dot, transparent: true, depthWrite: false, opacity: 0.95 }));
  flakes.frustumCulled = false; scene.add(flakes);
  function snow(dt, clock) {
    flakes.visible = Boolean(world.look.flakes);
    if (!flakes.visible) return;
    const p = flakes.geometry.attributes.position.array, cx = cam.x - 85, cz = cam.z - 65, mod = (v, m) => ((v % m) + m) % m;
    for (let i = 0; i < FLAKES * world.look.fall; i++) {
      if (!still.matches) sky[i * 3 + 1] -= speed[i] * dt;
      p[i * 3] = cx + mod(sky[i * 3] + Math.sin(clock * 0.6 + i) * 0.9 - cx, 170); p[i * 3 + 1] = mod(sky[i * 3 + 1], 70); p[i * 3 + 2] = cz + mod(sky[i * 3 + 2] - cz, 130);
    }
    flakes.geometry.setDrawRange(0, FLAKES * world.look.fall);
    flakes.geometry.attributes.position.needsUpdate = true;
  }

  // ---- Lamps: a halo in the air and a pool of light on the ground, both only at night ----
  const warm = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,190,96,.95)'); r.addColorStop(0.35, 'rgba(255,160,70,.36)'); r.addColorStop(1, 'rgba(255,140,50,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  let pools = null;
  function light() {
    if (pools) { scene.remove(pools); pools.dispose(); pools = null; }
    world.relight = false;
    const all = night ? [...lines.values()].flatMap(l => [...l.lamps, ...l.houses.flatMap(h => h.lamps)]) : [];
    if (!all.length) return;
    pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: warm, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -4 }), all.length * 2);
    all.forEach(([x, y, z, k], i) => {
      o.rotation.set(0, 0, 0); o.position.set(x, 0.12 + (y > 2 ? 0.62 : 0), z + 0.4); o.scale.setScalar(7.5 * k); o.updateMatrix(); pools.setMatrixAt(i * 2, o.matrix);
      o.position.set(x, y, z); o.scale.setScalar(y > 2 ? 2.6 : 0.001); o.rotation.set(1, 0.45, 0); o.updateMatrix(); pools.setMatrixAt(i * 2 + 1, o.matrix);
    });
    pools.frustumCulled = false; pools.renderOrder = 2; scene.add(pools);
  }

  // ---- Land ----
  function lay(specs, crew) {
    const key = JSON.stringify([specs.map(s => [s.id, s.graph.nodes.map(n => [n.id, n.type, n.x, n.y, n.agentId, n.criticId, n.memberIds]), s.graph.edges, ...s.graph.nodes.flatMap(n => (n.agentId ? [agentOf(n.agentId, s.cast)] : [])).map(a => a.color + a.letter)]), crew.map(a => [a.id, a.color, a.letter]), world.season]);
    if (key === layoutKey) return false;
    layoutKey = key;
    for (const l of lines.values()) l.dispose();
    land.forEach(m => { scene.remove(m); m.geometry.dispose(); });
    land = [];
    lines = new Map();
    let z = 0;
    const taken = [];
    for (const s of specs) {
      const ys = s.graph.nodes.map(n => n.y), deep = (Math.max(...ys) - Math.min(...ys)) * 0.115;
      const l = new Line(world, s, z);
      lines.set(s.id, l); taken.push(...l.taken());
      z += deep + (s.race ? 27 : 46);
    }
    park(crew); taken.push(...crew.flatMap((_, i) => [-8, -4, 0, 4, 8, 12, 16, 20, 24].map(d => [YARD.x + d, YARD.z + i * YARD.gap, 5.5])));

    // Which cells are flat: the ground rises with the distance to anything that was built.
    const cell = 6, near = new Map();
    for (const [x, zz, r] of taken) for (let i = -4; i <= 4; i++) for (let k = -4; k <= 4; k++) {
      const a = Math.floor(x / cell) + i, b = Math.floor(zz / cell) + k, d = Math.max(0, Math.hypot((a + 0.5) * cell - x, (b + 0.5) * cell - zz) - r);
      near.set(`${a},${b}`, Math.min(near.get(`${a},${b}`) ?? 99, d));
    }
    const free = (x, zz) => { // smooth between cells
      const fx = x / cell - 0.5, fz = zz / cell - 0.5, a = Math.floor(fx), b = Math.floor(fz), u = fx - a, v = fz - b, n = (p, q) => Math.min(22, near.get(`${p},${q}`) ?? 22);
      return (n(a, b) * (1 - u) + n(a + 1, b) * u) * (1 - v) + (n(a, b + 1) * (1 - u) + n(a + 1, b + 1) * u) * v;
    };
    const height = (x, zz) => { const k = clamp((free(x, zz) - 3) / 16); return k * k * (3 - 2 * k) * (noise(x / 30, zz / 26) * 8.5 + noise(x / 11 + 40, zz / 11) * 1.6) - 0.02; };
    const x0 = YARD.x - 170, x1 = 420, z0 = -240, z1 = z + 130, step = 4;
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.round((x1 - x0) / step), Math.round((z1 - z0) / step)).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), hi = new THREE.Color(world.look.ground), lo = new THREE.Color(world.look.dip), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), zz = p.getZ(i), far = clamp((-120 - zz) / 90);
      p.setY(i, height(x, zz) + far * far * noise(x / 46 + 9, zz / 40) * 46);
      c.copy(lo).lerp(hi, clamp(0.35 + noise(x / 17 + 7, zz / 17) * 0.8));
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const ground = new THREE.Mesh(g, mats.ground); ground.receiveShadow = true;
    scene.add(ground); land.push(ground);

    // Trees stand in woods, not evenly.
    const rnd = dice('forest'), spots = [[], []];
    for (let x = x0 + 90; x < 330; x += 3.7) for (let zz = -130; zz < z1 - 30; zz += 3.7) {
      const a = x + (rnd() - 0.5) * 3.4, b = zz + (rnd() - 0.5) * 3.4, wood = noise(a / 21 + 3, b / 19 + 5);
      if (free(a, b) > 1.2 && rnd() < (wood > 0.56 ? 0.72 : wood > 0.42 ? 0.13 : 0.018)) spots[world.look.leaf !== undefined && rnd() < (wood > 0.56 ? 0.14 : 0.5) ? 1 : 0].push([a, height(a, b), b, 0.7 + rnd() * 0.75, rnd() * 6]);
    }
    // One mesh for each square of land, so that woods outside the picture cost nothing.
    spots.forEach((at, i) => {
      if (!at.length) return;
      const kit = new Kit(); (i ? leafy : pine)(kit, world.look);
      const shape = kit.geometry(), squares = new Map();
      for (const t of at) { const k = `${Math.floor(t[0] / 60)},${Math.floor(t[2] / 60)}`; squares.get(k)?.push(t) ?? squares.set(k, [t]); }
      for (const trees of squares.values()) {
        const m = new THREE.InstancedMesh(shape, mats.paint, trees.length);
        trees.forEach(([x, y, zz, s, r], k) => { o.position.set(x, y, zz); o.rotation.set(0, r, 0); o.scale.setScalar(s); o.updateMatrix(); m.setMatrixAt(k, o.matrix); m.setColorAt(k, c.setHSL(0, 0, 0.82 + ((k * 37) % 19) / 100)); });
        m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere();
        scene.add(m); land.push(m);
      }
    });
    return true;
  }

  /** The engine shed: every agent's engine on a track of its own. */
  function park(crew) {
    if (yard) scene.remove(yard.g);
    const g = new THREE.Group(), kit = new Kit(), glow = new Kit(), engines = new Map();
    crew.forEach((a, i) => {
      const z = YARD.z + i * YARD.gap;
      const pts = Array.from({ length: 24 }, (_, k) => ({ x: YARD.x - 9 + k * 1.4, z }));
      kit.at().sweep(pts, [[-2.1, -0.3], [-1.25, 0.2], [1.25, 0.2], [2.1, -0.3]], world.look.ballast, 0.02);
      for (const side of [-0.52, 0.52]) kit.sweep(pts, [[side - 0.07, 0.24], [side - 0.07, 0.46], [side + 0.07, 0.46], [side + 0.07, 0.24]], '#6f7b8b');
      kit.at(YARD.x - 11, 0, z).add(slab(7, 5.2, YARD.gap - 0.3), i % 2 ? '#a83e2c' : '#b5432f').add(slab(7.4, 0.5, YARD.gap), world.look.cover ?? '#4b5566', 0, 5.2, 0).add(slab(0.3, 0.7, 5.4), a.color, 3.6, 4.2, 0).add(slab(0.2, 4, 4.8), '#1b1e25', 3.45, 0, 0);
      const e = engine(mats, a.color, a.letter); e.position.set(YARD.x + 6, 0.42, z); g.add(e); engines.set(a.id, e);
    });
    if (kit.pos.length) g.add(kit.mesh(mats.paint));
    scene.add(g);
    yard = { g, engines, crew };
  }

  // ---- Camera ----
  const cam = { x: 50, y: 0, z: 0, d: 700, az: 0.5, el: 0.6 }, goal = { ...cam }, hand = { x: 0, z: 0, k: 1, az: 0 };
  let born = true;
  /** The view of a set of points that fills the free part of the window best. */
  function fit(pts, { azs = [0.42], el = 0.62, pad = 1.08, min = 90 }) {
    const w = Math.max(120, size.w - inset.l - inset.r), h = Math.max(120, size.h - inset.t - inset.b);
    let best;
    for (const az of azs) {
      let a = [1e9, -1e9], b = [1e9, -1e9];
      const sa = Math.sin(az), ca = Math.cos(az), se = Math.sin(el), ce = Math.cos(el);
      for (const [x, y, z] of pts) { const u = x * ca - z * sa, v = -x * sa * se + y * ce - z * ca * se; a = [Math.min(a[0], u), Math.max(a[1], u)]; b = [Math.min(b[0], v), Math.max(b[1], v)]; }
      const unit = 2 * Math.tan((LENS * Math.PI) / 360) / size.h, d = Math.max((a[1] - a[0]) / (w * unit), (b[1] - b[0]) / (h * unit), min) * pad;
      if (!best || d < best.d * 0.97) { // back from the middle of the view to a point on the ground
        const u = (a[0] + a[1]) / 2, v = (b[0] + b[1]) / 2;
        best = { d, az, el, x: u * ca - (v / se) * sa, z: -u * sa - (v / se) * ca, y: 0 };
      }
    }
    return best;
  }
  function aim() {
    const f = want?.focus;
    if (!f) return;
    const tall = (size.w - inset.l - inset.r) / Math.max(1, size.h - inset.t - inset.b) < 1.25;
    if (f.agent !== undefined && yard) {
      const e = yard.engines.get(f.agent);
      if (e) Object.assign(goal, fit([[YARD.x + 3, 0, e.position.z - 1.4], [YARD.x + 9, 4.6, e.position.z + 1.4]], { azs: [0.72], el: 0.36, min: 42, pad: 1.5 }));
      else Object.assign(goal, fit(yard.crew.length ? [[YARD.x - 8, 0, -4], [YARD.x + 12, 6, -4], [YARD.x + 12, 0, YARD.z + (yard.crew.length - 1) * YARD.gap + 4], [YARD.x - 8, 6, YARD.z + (yard.crew.length - 1) * YARD.gap + 4]] : [[YARD.x, 0, 0], [YARD.x + 20, 5, 20]], { azs: [0.95], el: 0.52, pad: 1.1 }));
    } else {
      const l = lines.get(f.line) ?? lines.values().next().value;
      if (!l) return;
      if (f.race) { // every line of the race, from its first station to its last
        const pts = [...lines.values()].flatMap(x => Object.values(x.spots)).flatMap(p => [[p.x - 9, 0, p.z + 4], [p.x + (p.node.type === 'output' ? 21 : 9), 0, p.z + 4], [p.x - 8, 9, p.z - 5], [p.x + 8, 9, p.z - 5]]);
        Object.assign(goal, fit(pts, { azs: tall ? [0.42, 0.7, 0.95] : [0.3, 0.45], el: 0.66 }));
        return;
      }
      const some = f.nodes?.map(id => l.spots[id]).filter(Boolean), all = some?.length ? some : Object.values(l.spots), close = Boolean(some?.length);
      const pts = all.flatMap(p => [...(p.node.type === 'output' ? [[p.x + 17, 0, p.z + 3], [p.x + 14, 11, p.z - 4]] : []), [p.x - (close ? 12 : 9), 0, p.z + 5], [p.x + (close ? 12 : 9), 0, p.z + 5], [p.x - 8, close ? 10 : 9, p.z - 6], [p.x + 8, close ? 10 : 9, p.z - 6]]);
      if ((close ? f.town : f.town !== false) && l.houses.length) pts.push(...l.plots.slice(0, Math.min(10, l.houses.length)).flatMap(p => [[p.x + 6, 0, p.z + 4], [p.x, 6, p.z - 4]]));
      Object.assign(goal, fit(pts, close ? { azs: [0.5], el: 0.56, min: 95 } : { azs: tall ? [0.42, 0.7, 0.95, 1.15] : [0.36, 0.5], el: tall ? 0.7 : 0.58 }));
    }
  }
  function home() { Object.assign(hand, { x: 0, z: 0, k: 1, az: 0 }); wake(); }
  function zoom(f) { hand.k = clamp(hand.k * f, 0.25, 2.6); wake(); }

  const eye = new THREE.Vector3(), look = new THREE.Vector3(), from = new THREE.Vector3(), ahead = new THREE.Vector3();
  let riding = 0;
  function shoot(dt) {
    const k = born || still.matches ? 1 : 1 - Math.exp(-dt * 2.6);
    const to = { x: goal.x + hand.x, y: goal.y, z: goal.z + hand.z, d: goal.d * hand.k, az: goal.az + hand.az, el: goal.el };
    let moving = false;
    for (const key of Object.keys(to)) { const d = to[key] - cam[key]; if (Math.abs(d) > (key === 'az' || key === 'el' ? 0.0005 : 0.02)) moving = true; cam[key] += d * k; }
    born = false;
    look.set(cam.x, cam.y, cam.z);
    eye.set(cam.x + Math.sin(cam.az) * Math.cos(cam.el) * cam.d, cam.y + Math.sin(cam.el) * cam.d, cam.z + Math.cos(cam.az) * Math.cos(cam.el) * cam.d);
    let lens = LENS;
    const train = world.ride && rideOn();
    riding += ((train ? 1 : 0) - riding) * (still.matches ? 1 : 1 - Math.exp(-dt * 2.2));
    if (train) { train.localToWorld(from.set(-13, 5.4, 4.6)); train.localToWorld(ahead.set(9, 0.8, -0.6)); }
    if (riding > 0.002) { const e = riding * riding * (3 - 2 * riding); eye.lerp(from, e); look.lerp(ahead, e); lens = LENS + 33 * e; moving = true; }
    camera.position.copy(eye); camera.fov = lens; camera.near = riding > 0.3 ? 0.5 : 20;
    camera.setViewOffset(size.w, size.h, (inset.r - inset.l) / 2, (inset.b - inset.t) / 2, size.w, size.h);
    camera.lookAt(look);
    const d = eye.distanceTo(look), r = Math.min(170, Math.max(38, d * 0.23 * Math.max(1, (size.w / size.h) * 0.72)));
    scene.fog.near = riding > 0.5 ? 40 : d + 60; scene.fog.far = riding > 0.5 ? 260 : d + 430;
    const s = sun.shadow.camera; s.left = -r; s.right = r; s.top = r; s.bottom = -r; s.near = 10; s.far = 520; s.updateProjectionMatrix();
    // Whole steps of a shadow pixel keep the shadows from shimmering while the camera moves.
    const snap = (2 * r) / 3072 * 8, sx = Math.round(look.x / snap) * snap, sz = Math.round(look.z / snap) * snap;
    sun.target.position.set(sx, 0, sz); sun.position.set(sx - 118, 142, sz + 82);
    return moving;
  }
  /** The engine to ride behind: the train that is moving, or else the one that works. */
  function rideOn() {
    const l = lines.get(want?.focus?.line);
    if (!l?.run) return null;
    return l.lead(when(l));
  }

  // ---- What to show ----
  function set(next) {
    want = next;
    const theme = next.night ? 'night' : 'day', L = LIGHT[theme];
    if (world.season !== next.season) { world.season = next.season; world.look = SEASONS[next.season]; }
    const wasNight = night;
    night = next.night;
    if (lay(next.lines, next.crew)) world.relight = true;
    renderer.setClearColor(L.sky); scene.fog.color.set(L.sky);
    sun.color.set(L.sun); sun.intensity = L.sunI; air.color.set(L.top); air.groundColor.set(L.under); air.intensity = L.ambI;
    mats.glow.color.set(night ? '#ffca6b' : L.glass); mats.glow.emissive.set(night ? '#ffb648' : '#000'); mats.glow.emissiveIntensity = L.lit;
    cloud.material.emissiveIntensity = night ? 0.08 : 0.3; flakes.material.color.set(world.look.flakes ?? '#fff'); flakes.material.opacity = night ? 0.6 : 0.95;
    for (const s of next.lines) { const l = lines.get(s.id); l.show(s.run ?? null); l.town(s.houses ?? []); }
    if (world.relight || night !== wasNight) light();
    const key = JSON.stringify(next.focus);
    if (key !== world.focusKey) { world.focusKey = key; Object.assign(hand, { x: 0, z: 0, k: 1, az: 0 }); }
    if (JSON.stringify(next.inset) !== JSON.stringify(inset)) inset = next.inset;
    aim(); wake();
  }
  const when = l => (l.run?.at ? l.run.at() : Date.now());
  // A slow graphics chip gets a coarser picture instead of a jerky one.
  let fine = 2, slow = 0;
  function pace(gap) {
    slow = gap > 30 ? slow + 1 : Math.max(0, slow - 1);
    if (slow < 45 || fine <= 0.75) return;
    slow = 0; fine = fine > 1.5 ? 1.5 : fine > 1 ? 1 : 0.75;
    renderer.setPixelRatio(Math.min(devicePixelRatio, fine));
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || (w === size.w && h === size.h)) return;
    size = { w, h };
    renderer.setPixelRatio(Math.min(devicePixelRatio, fine)); renderer.setSize(w, h, false);
    camera.aspect = w / h; aim(); wake();
  }

  // ---- Loop ----
  let raf = 0, last = 0, awake = 0, gone = false, flowing = false;
  function wake() { awake = performance.now() + 700; raf ||= requestAnimationFrame(tick); }
  function tick(now) {
    raf = 0;
    if (gone) return;
    const dt = Math.min(0.06, (now - last) / 1000 || 0.016), clock = now / 1000;
    let busy = false;
    try {
      for (const l of lines.values()) if (l.frame(when(l), dt, clock)) busy = true;
      if (yard && want?.focus?.agent) { const e = yard.engines.get(want.focus.agent); if (e) puff(e, 0.4, dt, 0.8); }
      const moving = shoot(dt), smoke = drift(dt);
      snow(still.matches ? 0 : dt, still.matches ? 0 : clock);
      if (!still.matches) for (const l of lines.values()) l.skate(clock); else if (!last) for (const l of lines.values()) l.skate(0);
      world.clock.draw();
      renderer.render(scene, camera);
      label();
      if (flowing) pace(now - last);
      last = now;
      // Weather alone runs at a third of the frames: nobody notices, and the fan stays off.
      flowing = busy || moving || smoke || now < awake;
      if (flowing) raf = requestAnimationFrame(tick);
      else if (!still.matches) setTimeout(() => { raf ||= requestAnimationFrame(tick); }, 45);
    } catch (e) { onError(e); }
  }
  /** Moves the signs, which are ordinary page elements, to where their stations are on the screen. */
  function label() {
    for (const [el, at] of pins) {
      const p = place(at);
      if (!p) { el.style.visibility = 'hidden'; continue; }
      spot.set(p[0], p[1], p[2]).project(camera);
      const x = ((spot.x + 1) / 2) * size.w, y = ((1 - spot.y) / 2) * size.h;
      const out = spot.z > 1 || x < inset.l - 60 || x > size.w - inset.r + 60 || y < inset.t - 20 || y > size.h - inset.b + 90;
      el.style.visibility = out || riding > 0.5 ? 'hidden' : '';
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    }
  }
  function place(at) {
    if (at.agent) { const e = yard?.engines.get(at.agent); return e && [e.position.x, 5.4, e.position.z]; }
    const l = lines.get(at.line);
    if (at.lead) { const e = l?.lead(when(l)); if (e) return [e.position.x, 5.2, e.position.z]; }
    if (at.house) { const h = l?.houses.find(x => x.id === at.house); return h && [h.x, 4.8, h.z]; }
    const s = l?.spots[at.node];
    return s && [s.x, { approval: 11.4, output: 8.4, flow: 13, start: 6.9 }[s.node.type] ?? 7.2, s.z - (s.node.type === 'output' ? 0 : s.node.type === 'approval' ? 2.6 : 5)];
  }

  // ---- Pointer ----
  const ray = new THREE.Raycaster(), flat = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
  const ground = e => { const r = canvas.getBoundingClientRect(); ray.setFromCamera({ x: ((e.clientX - r.left) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.top) / r.height) * 2 }, camera); return ray.ray.intersectPlane(flat, hit); };
  function under(e) {
    const p = ground(e);
    if (!p) return null;
    for (const l of lines.values()) {
      const h = l.houses.find(x => Math.hypot(x.x - p.x, x.z - p.z + 1) < 2.6);
      if (h) return { line: l.id, house: h.id };
      const s = Object.values(l.spots).find(x => Math.abs(x.x - p.x) < 9 && p.z > x.z - 9 && p.z < x.z + 3);
      if (s) return { line: l.id, node: s.node.id };
    }
    const a = yard?.crew.find((_, i) => Math.abs(YARD.z + i * YARD.gap - p.z) < 3 && Math.abs(p.x - YARD.x - 4) < 10);
    return a ? { agent: a.id } : null;
  }
  const fingers = new Map();
  let drag = null;
  canvas.addEventListener('pointerdown', e => { fingers.set(e.pointerId, e); canvas.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, turn: e.button === 2 || e.shiftKey, moved: false }; });
  canvas.addEventListener('pointermove', e => {
    if (!drag) { if (e.pointerType === 'mouse') { const u = under(e); canvas.style.cursor = u ? 'pointer' : 'grab'; onHover(u); } return; }
    const before = [...fingers.values()];
    if (before.length === 2) {
      const gap = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }, was = gap();
      fingers.set(e.pointerId, e); zoom(was / gap()); drag.moved = true;
      return;
    }
    fingers.set(e.pointerId, e);
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true; canvas.style.cursor = 'grabbing'; onHover(null);
    const unit = (2 * Math.tan((LENS * Math.PI) / 360) * cam.d) / size.h, u = -dx * unit, v = (-dy * unit) / Math.sin(cam.el);
    if (drag.turn) hand.az -= dx * 0.005;
    else { hand.x += u * Math.cos(cam.az) + v * Math.sin(cam.az); hand.z += -u * Math.sin(cam.az) + v * Math.cos(cam.az); }
    drag.x = e.clientX; drag.y = e.clientY; wake();
  });
  const up = e => { fingers.delete(e.pointerId); if (drag && !drag.moved && e.type === 'pointerup') onPick(under(e)); if (!fingers.size) drag = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => onHover(null));
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -80, 80) / 420)); }, { passive: false });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); onError(new Error('The graphics card was reset.')); });
  const seen = () => { if (!document.hidden) wake(); };
  document.addEventListener('visibilitychange', seen);
  const ro = new ResizeObserver(resize); ro.observe(canvas);
  function dispose() { gone = true; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', seen); renderer.dispose(); }
  resize();
  return world;
}
