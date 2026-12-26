// One workflow as a railway line: its track, stations, signals, trains and the houses that its finished runs have built.
import * as THREE from '../three/three.module.js';
import { incoming, outgoing, stepAgents } from '../shared/graph.js';
import { timetable, TRAVEL } from '../story.js';
import { Kit, Path, X, Z, ball, block, clamp, cone, dice, drum, slab } from './kit.js';
import { CLOCK, FOOT, engine, house, semaphore, station, wagon } from './models.js';

const WORKS = ['agent', 'team', 'refine', 'map'];
const MAIL = { color: '#2b2f38', letter: '✉' };
const FRONT = 4.6; // where an engine stands in its station, measured from the middle
/** Corner points of a track. It leaves and enters stations straight, because trains stand there. */
function corners(a, b, near) {
  const out = 9, into = 10.5, dx = b.x - a.x, h = Math.abs(b.z - a.z);
  if (h < 0.2) return [a, b];
  if (dx < out + into + 3) { // The next step is behind or above: leave to the right and come back in from the left.
    const z = h > 9 ? a.z + (b.z - a.z) / 2 : a.z + 11 * (Math.sign(b.z - a.z) || 1);
    return [a, { x: a.x + out + 4, z: a.z }, { x: a.x + out + 4, z }, { x: b.x - into - 4, z }, { x: b.x - into - 4, z: b.z }, b];
  }
  const free = dx - out - into, turn = Math.min(free, h * 0.8), start = a.x + out + (near === 'from' ? 0 : near === 'to' ? free - turn : (free - turn) / 2);
  return [a, { x: start, z: a.z }, { x: start + turn, z: b.z }, b];
}
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const TOWN = 48;

export class Line {
  constructor(world, { id, graph, cast, race }, z0) {
    Object.assign(this, { world, id, graph, cast, z0, race, group: new THREE.Group(), trains: {}, crew: {}, signals: {}, stops: {}, houses: [], skaters: [] });
    const top = Math.min(...graph.nodes.map(n => n.y)), left = Math.min(...graph.nodes.map(n => n.x));
    this.spots = Object.fromEntries(graph.nodes.map(n => [n.id, { node: n, x: (n.x - left) * X, z: z0 + (n.y - top) * Z }]));
    this.steps = null;
    this.lay();
    this.build();
    world.scene.add(this.group);
  }

  agents(n) { return stepAgents(n).map(id => this.world.agentOf(id, this.cast)); }

  /** Works out where every track runs. Lines that meet at a station get platforms side by side. */
  lay() {
    const { graph, spots } = this, edges = graph.edges.filter(e => spots[e.from] && spots[e.to]);
    this.paths = {};
    for (const e of edges) {
      const a = spots[e.from], b = spots[e.to], ins = incoming({ edges }, e.to), outs = outgoing({ edges }, e.from);
      const slot = (list, me, end) => { const o = [...list].sort((p, q) => spots[p[end]].z - spots[q[end]].z); return o.indexOf(me); };
      const dz = a.node.type === 'start' ? slot(outs, e, 'to') * 2.7 : 0, ez = ins.length > 1 ? slot(ins, e, 'from') * 2.7 : 0;
      const pts = corners({ x: a.x, z: a.z + dz }, { x: b.x, z: b.z + ez }, outs.length > 1 ? 'from' : ins.length > 1 ? 'to' : 'mid');
      const path = new Path(pts, 5);
      const through = !['start', 'output'].includes(b.node.type) && ez === 0;
      this.paths[e.id] = Object.assign(path, {
        edge: e, from: a, to: b, bay: ez !== 0,
        leave: a.node.type === 'approval' ? -5 : a.node.type === 'start' ? 2 : a.node.type === 'router' ? -3 : a.node.type === 'flow' ? 11 : FRONT,
        stop: b.node.type === 'approval' ? path.length - 5 : b.node.type === 'router' ? path.length - 3 : b.node.type === 'output' ? path.length + 3.6 : b.node.type === 'flow' ? path.length : through ? path.length - 9.5 : path.length + 1,
      });
    }
  }

  build() {
    const { world, graph, spots } = this, look = world.look, kit = new Kit(), glow = new Kit();
    const sleepers = [];
    for (const p of Object.values(this.paths)) {
      const far = p.to.node.type === 'output' ? 5.5 : p.bay ? 3 : 0, pts = [];
      for (let s = p.from.node.type === 'start' ? -9 : 0; s < p.length + far; s += 1.1) pts.push(p.at(s));
      pts.push(p.at(p.length + far));
      kit.sweep(pts, [[-1.75, 0.01], [-1.25, 0.2], [1.25, 0.2], [1.75, 0.01]], look.ballast, 0.02);
      for (const side of [-0.52, 0.52]) kit.sweep(pts, [[side - 0.07, 0.3], [side - 0.07, 0.46], [side + 0.07, 0.46], [side + 0.07, 0.3]], '#6f7b8b');
      for (let s = p.from.node.type === 'start' ? -9 : 0; s < p.length + far; s += 0.92) sleepers.push(p.at(s));
      if (far) { const e = p.at(p.length + far); kit.at(e.x, 0, e.z).add(slab(0.4, 1.1, 1.9), '#d8281c', 0, 0.3, 0).add(slab(0.44, 0.25, 1.95), '#fff', 0, 0.75, 0).at(); }
    }
    for (const n of graph.nodes) {
      const at = spots[n.id], who = this.agents(n);
      if (n.type === 'approval') {
        const s = (this.signals[n.id] = semaphore(world.mats));
        s.position.set(at.x + 0.5, 0, at.z - 2.6);
        this.group.add(s);
        continue;
      }
      kit.at(at.x, 0, at.z); glow.at(at.x, 0, at.z);
      station(kit, glow, look, n, who, incoming(graph, n.id).length);
      if (n.type === 'output') for (const [x, z, ry] of [[8.2, -4.22, 0], [9.58, -5.6, Math.PI / 2]]) { const c = new THREE.Mesh(CLOCK, world.clock.material); c.position.set(at.x + x, 9.05, at.z + z); c.rotation.y = ry; this.group.add(c); }
      if (n.type === 'refine' || n.type === 'map') { // a passing loop, or sidings, in front of the platform
        const loops = n.type === 'map' ? 2 : 1;
        for (let i = 1; i <= loops; i++) {
          const d = i * 2.7, p = new Path([[-11.5 + i, 0], [-8 + i, d], [8 - i, d], [11.5 - i, 0]].map(([x, z]) => ({ x: at.x + x, z: at.z + z })), 2.5), pts = [];
          for (let s = 0; s <= p.length; s += 0.8) pts.push(p.at(s));
          kit.sweep(pts, [[-1.5, 0], [-1.15, 0.16], [1.15, 0.16], [1.5, 0]], look.ballast, 0.015);
          for (const side of [-0.52, 0.52]) kit.sweep(pts, [[side - 0.07, 0.2], [side - 0.07, 0.44], [side + 0.07, 0.44], [side + 0.07, 0.2]], '#6f7b8b');
          for (let s = 0.4; s < p.length; s += 0.92) sleepers.push(p.at(s));
        }
      }
      if (WORKS.includes(n.type) && who[0]) this.crew[n.id] = this.train(who[0], n.id, n.type === 'agent' ? 2 : 2);
    }
    const tie = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.16, 1.9), new THREE.MeshLambertMaterial({ color: look.sleeper }), sleepers.length);
    const o = new THREE.Object3D();
    sleepers.forEach((s, i) => { o.position.set(s.x, 0.26, s.z); o.rotation.y = -Math.atan2(s.dz, s.dx); o.updateMatrix(); tie.setMatrixAt(i, o.matrix); });
    tie.receiveShadow = true;
    this.group.add(tie);
    if (!this.race) this.pond(kit, look); // the lines of a race lie too close together for one
    kit.at(); glow.at();
    this.lamps = glow.lamps;
    if (kit.pos.length) this.group.add(kit.mesh(world.mats.paint));
    if (glow.pos.length) this.group.add(glow.mesh(world.mats.glow, { cast: false }));

    // Where houses can stand: beyond the end of the line, nearest first.
    const end = graph.nodes.filter(n => n.type === 'output').map(n => spots[n.id])[0] ?? Object.values(spots).sort((a, b) => b.x - a.x)[0], r = dice(this.id);
    this.plots = [];
    for (let i = 0; i < 8; i++) for (let k = -3; k < 4; k++) this.plots.push({ x: end.x + 14.5 + i * 5 + (k % 2) * 1.2 + r() * 1.2, z: end.z + k * 5.4 + (r() - 0.5) * 1.6, ry: (r() - 0.5) * 0.3, d: i * 1.25 + Math.abs(k - 0.4) * 0.9 + r() * 0.8 });
    this.plots.sort((a, b) => a.d - b.d);
    this.end = end;
  }

  /** A pond in front of the line, with skaters in winter and boats when the water is open. */
  pond(kit, look) {
    const all = Object.values(this.spots), r = dice(`pond${this.id}`), x0 = Math.min(...all.map(p => p.x)), x1 = Math.max(...all.map(p => p.x)), z1 = Math.max(...all.map(p => p.z));
    const c = (this.water = { x: x0 + (x1 - x0) * (0.3 + r() * 0.25), z: z1 + 19 + r() * 3, a: 11 + r() * 3, b: 5.6 + r() * 1.4 });
    const shape = new THREE.Shape(Array.from({ length: 26 }, (_, i) => { const t = (i / 26) * Math.PI * 2, k = 1 + 0.13 * Math.sin(t * 2 + 1) + 0.07 * Math.sin(t * 5); return new THREE.Vector2(Math.cos(t) * c.a * k, Math.sin(t) * c.b * k); }));
    kit.at(c.x, 0, c.z).add(new THREE.ShapeGeometry(shape), look.shore, 0, 0.03, 0, { rx: -Math.PI / 2, s: 1.09 }).add(new THREE.ShapeGeometry(shape), look.water, 0, 0.07, 0, { rx: -Math.PI / 2 });
    this.skaters = Array.from({ length: look.cover ? 5 : 2 }, (_, i) => {
      const k = new Kit(), coat = ['#d8281c', '#0b5bd3', '#ffc91f', '#1f8a4c', '#8f3fb0'][i];
      if (look.cover) k.add(drum(0.12, 0.16, 0.5, 6), '#1b1e25').add(cone(0.34, 1, 8), coat, 0, 0.35, 0).add(ball(0.2, 10, 8), '#f2c9a4', 0, 1.45, 0).add(cone(0.19, 0.34, 8), coat, 0, 1.56, 0);
      else k.add(block(1.7, 0.35, 0.8, 0.12), coat, 0, 0, 0).add(slab(0.07, 2, 0.07), '#6b4a32', 0.1, 0.3, 0).add(cone(0.85, 1.6, 3), '#fff', -0.25, 0.6, 0);
      const m = k.mesh(this.world.mats.paint); this.group.add(m);
      return { m, p: r() * 6, v: (0.28 + r() * 0.3) * (look.cover ? 1 : 0.3) * (i % 2 ? -1 : 1), k: 0.35 + r() * 0.42 };
    });
  }
  skate(clock) {
    for (const { m, p, v, k } of this.skaters) {
      const t = p + clock * v, x = Math.cos(t) * k * this.water.a, z = Math.sin(t) * k * this.water.b * (1 + 0.2 * Math.sin(t * 2));
      m.position.set(this.water.x + x, 0.09, this.water.z + z);
      m.rotation.set(0.1 * Math.sin(clock * 3 + p), -t - Math.PI / 2 * Math.sign(v), 0);
    }
  }

  train(agent, key, wagons) {
    const g = new THREE.Group(), cars = [engine(this.world.mats, agent.color, agent.letter)];
    for (let i = 0; i < wagons; i++) cars.push(wagon(this.world.mats, agent.color, `${key}${i}`));
    g.add(...cars);
    g.visible = false;
    this.group.add(g);
    return { g, cars, gaps: [0, ...cars.slice(1).map((_, i) => 4.55 + i * 3.85)], s: 0 };
  }
  /** Puts a train on a path with its engine at distance `s`. */
  place(train, path, s, cargo) {
    train.g.visible = true;
    train.cars.forEach((c, i) => {
      const a = path.at(s - train.gaps[i]);
      c.position.set(a.x, 0.42, a.z);
      c.rotation.y = -Math.atan2(a.dz, a.dx);
      if (i) c.userData.load(clamp(cargo * (train.cars.length - 1) - (train.cars.length - 1 - i)));
    });
    const turn = (s - train.s) / 0.45;
    if (Math.abs(turn) < 8) for (const w of train.cars[0].userData.wheels) w.rotation.z -= turn;
    train.s = s;
  }

  /** The agent whose engine carries work along an edge: signals and points pass on whatever came in. */
  carrier(e, seen = 0) {
    const from = this.spots[e.from].node;
    if (WORKS.includes(from.type)) return this.agents(from)[0];
    if (from.type === 'start' || seen > 20) return MAIL;
    const before = incoming(this.graph, from.id).filter(x => this.paths[x.id]);
    return before.length ? this.carrier(before.find(x => this.times?.[x.id]) ?? before[0], seen + 1) : MAIL;
  }

  /** `run` is { steps, live } or null. Steps are the final ones: `t` decides how much of them has happened. */
  show(run) {
    this.run = run;
    this.halts = run?.halts ?? [];
    this.steps = run?.steps ?? null;
    this.times = run ? timetable(this.graph, run.steps) : {};
  }

  /** Swings a signal towards clear or stop. The lamp breathes while someone is asked to decide. */
  swing(sig, clear, asks, dt, clock) {
    const goal = clear ? -0.8 : 0, arm = sig.userData.arm, off = Math.abs(arm.rotation.z - goal) > 0.004;
    if (off) arm.rotation.z += (goal - arm.rotation.z) * (1 - Math.exp(-dt * 7)); else arm.rotation.z = goal;
    sig.userData.lamp.material.color.set(clear ? '#16d06a' : '#ff3b2a').multiplyScalar(asks ? 0.75 + 0.45 * Math.sin(clock * 5) : 1);
    return off;
  }

  /** The engine that leads on this line: the last train to have left, or else one that works. */
  lead(t) {
    const go = Object.entries(this.times ?? {}).filter(([id, [a]]) => a <= t && this.trains[id]?.g.visible).sort((a, b) => b[1][0] - a[1][0])[0];
    return go ? this.trains[go[0]].cars[0] : Object.values(this.crew).find(c => c.g.visible)?.cars[0];
  }

  /** Moves everything to time `t`. Returns whether something is still moving. */
  frame(t, dt, clock) {
    const { graph, spots, steps, times, world } = this;
    let busy = false;
    for (const n of graph.nodes) {
      const crew = this.crew[n.id], at = spots[n.id], s = steps?.[n.id];
      if (crew) {
        const outs = outgoing(graph, n.id).filter(e => times[e.id]);
        const gone = outs.length && Math.min(...outs.map(e => times[e.id][0])) <= t;
        const works = s?.startedAt != null && s.startedAt <= t && !(s.endedAt <= t) && s.status !== 'waiting';
        crew.g.visible = !gone;
        if (!gone) {
          const straight = (crew.straight ??= new Path([{ x: at.x - 30, z: at.z }, { x: at.x + 30, z: at.z }]));
          const cargo = !s || s.startedAt > t ? 0 : s.endedAt <= t ? 1 : 1 - Math.exp(-(t - s.startedAt) / 9000);
          const shake = works ? Math.sin(clock * 31) * 0.012 : 0;
          this.place(crew, straight, 30 + FRONT + shake, cargo);
          if (works) { world.puff(crew.cars[0], 0.55, dt, 0.8); busy = true; }
        }
      }
      const sig = this.signals[n.id];
      if (sig) {
        const clear = s && s.endedAt <= t && s.route !== 'rejected', asks = s && s.startedAt <= t && !(s.endedAt <= t);
        if (this.swing(sig, clear, asks, dt, clock)) busy = true;
      }
      // A person can put a signal in front of any station. Once lifted it stands there with its arm down until the next run.
      const halt = this.halts.includes(n.id);
      if (halt && !this.stops[n.id]) { const x = (this.stops[n.id] = semaphore(world.mats)); x.position.set(at.x - 6, 0, at.z + 2.7 * Math.max(incoming(graph, n.id).length - 1, { refine: 1, map: 2 }[n.type] ?? 0) + 2.7); this.group.add(x); } // in front of every track that ends here
      if (this.stops[n.id] && this.swing(this.stops[n.id], !halt, halt, dt, clock)) busy = true;
    }
    for (const [id, path] of Object.entries(this.paths)) {
      const slot = times[id];
      let train = this.trains[id];
      if (!slot || slot[0] > t) { if (train) train.g.visible = false; continue; }
      const who = this.carrier(path.edge);
      if (!train || train.who !== who.color + who.letter) {
        if (train) this.group.remove(train.g);
        train = this.trains[id] = Object.assign(this.train(who, id, 2), { who: who.color + who.letter, fresh: true });
      }
      const k = clamp((t - slot[0]) / TRAVEL), to = path.to.node;
      // Work that goes on through a signal or over points takes its train along.
      const on = k >= 1 && ['approval', 'router'].includes(to.type) && outgoing(graph, to.id).some(e => times[e.id]?.[0] <= t);
      if (on) { train.g.visible = false; continue; }
      const s = path.leave + (path.stop - path.leave) * ease(k);
      if (train.fresh) { train.s = s; train.fresh = false; }
      this.place(train, path, s, 1);
      if (k < 1) { busy = true; world.puff(train.cars[0], 1, dt, k < 0.6 ? 1.15 : 0.6); }
    }
    for (const h of this.houses) if (h.grow < 1) { h.grow = Math.min(1, h.grow + dt / 0.9); const g = h.grow, k = 1 + 2.2 * (g - 1) ** 3 + 1.2 * (g - 1) ** 2; h.mesh.scale.setScalar(Math.max(0.001, k)); h.glow?.scale.setScalar(Math.max(0.001, k)); busy = true; }
    return busy;
  }

  /** Builds the town: `runs` are finished runs, oldest first. */
  town(runs) {
    const list = runs.slice(-TOWN), key = list.map(r => r.id).join();
    if (key === this.townKey) return;
    const known = new Set(this.houses.map(h => h.id)), first = this.townKey == null;
    this.townKey = key;
    this.houses.forEach(h => { this.group.remove(h.mesh); if (h.glow) this.group.remove(h.glow); });
    this.houses = list.map((r, i) => {
      const p = this.plots[i], kit = new Kit(), glow = new Kit();
      kit.at(0, 0, 0, p.ry); glow.at(0, 0, 0, p.ry);
      house(kit, glow, this.world.look, r.id, r.done);
      const mesh = kit.mesh(this.world.mats.paint), lit = glow.pos.length ? glow.mesh(this.world.mats.glow, { cast: false }) : null;
      for (const m of [mesh, lit]) if (m) { m.position.set(p.x, 0, p.z); this.group.add(m); }
      const fresh = !first && !known.has(r.id);
      if (fresh) { mesh.scale.setScalar(0.001); lit?.scale.setScalar(0.001); }
      return { id: r.id, x: p.x, z: p.z, mesh, glow: lit, grow: fresh ? 0 : 1, lamps: glow.lamps.map(([x, y, z, k]) => [x + p.x, y, z + p.z, k]) };
    });
    this.world.relight = true;
  }

  /** Ground that trees have to leave free, as [x, z, reach]. */
  taken() {
    const out = [];
    for (const p of Object.values(this.paths)) for (let s = -9; s < p.length + 6; s += 3) { const a = p.at(s); out.push([a.x, a.z, 4]); }
    for (const { node, x, z } of Object.values(this.spots)) { const [w, d] = FOOT[node.type] ?? FOOT.agent; for (let i = -w; i <= w; i += 3.5) for (let k = -d; k <= 3; k += 3.5) out.push([x + i, z + k, 4]); }
    for (const p of this.plots) out.push([p.x, p.z, 3.4]);
    if (this.water) for (const i of [-1.05, -0.6, 0, 0.6, 1.05]) for (const k of [-0.5, 0.5]) out.push([this.water.x + i * this.water.a, this.water.z + k * this.water.b, 5]);
    return out;
  }
  dispose() { this.world.scene.remove(this.group); this.group.traverse(o => { if (o.isInstancedMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
}
