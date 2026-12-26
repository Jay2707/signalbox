// Workflows drawn as transit maps: agents are lines, steps are stations.
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from './vendor/standalone.module.js';
import { incoming, outgoing, stepAgents, STEP_TYPES } from './shared/graph.js';
import { Bullet, Icon, agentOf } from './ui.js';
import { money, span } from './format.js';
import { useNow } from './api.js';
import { lineState } from './story.js';

const lineOf = (n, cast) => (n && ['agent', 'team', 'refine', 'map'].includes(n.type) && n.agentId ? agentOf(n.agentId, cast).color : null);

/** Horizontal and 45° segments between two points. `near` says on which side the turn happens. */
function track(a, b, near, clear) {
  const dx = b.x - a.x, dy = b.y - a.y, h = Math.abs(dy), s = Math.sign(dy);
  if (h < 1) return [a, b];
  if (dx < clear) { // The next step is behind or above: leave to the right and come back in from the left.
    const out = a.x + clear, back = b.x - clear, mid = h > 60 ? a.y + dy / 2 : a.y + 70 * (s || 1);
    return [a, { x: out, y: a.y }, { x: out, y: mid }, { x: back, y: mid }, { x: back, y: b.y }, b];
  }
  // A steep line gives up some of its straight ends to stay at 45°.
  const room = Math.max(dx - 2 * clear, Math.min(h, dx - 2 * Math.min(clear, 30)), 20);
  const turn = Math.min(h, room);
  const start = h > room ? a.x + (dx - turn) / 2 : near === 'from' ? a.x + Math.min(clear, dx - turn) : near === 'to' ? b.x - turn - Math.min(clear, dx - turn) : a.x + (dx - turn) / 2;
  if (h <= room) return [a, { x: start, y: a.y }, { x: start + turn, y: b.y }, b];
  const half = turn / 2;
  return [a, { x: start, y: a.y }, { x: start + half, y: a.y + s * half }, { x: start + half, y: b.y - s * half }, { x: start + turn, y: b.y }, b];
}
function curve(p, r) {
  let d = `M${p[0].x} ${p[0].y}`;
  for (let i = 1; i < p.length - 1; i++) {
    const cut = (q, w) => { const l = Math.hypot(w.x - q.x, w.y - q.y) || 1, k = Math.min(r, l / 2) / l; return `${q.x + (w.x - q.x) * k} ${q.y + (w.y - q.y) * k}`; };
    d += `L${cut(p[i], p[i - 1])}Q${p[i].x} ${p[i].y} ${cut(p[i], p[i + 1])}`;
  }
  return `${d}L${p.at(-1).x} ${p.at(-1).y}`;
}

/** Works out every line of a map: its path, its colour and where its label goes. */
function drawLines(g, cast, { kx = 1, ky = 1, clear = 62, gap = 9, r = 16 } = {}) {
  const at = Object.fromEntries(g.nodes.map(n => [n.id, n]));
  const edges = g.edges.filter(e => at[e.from] && at[e.to]);
  const color = e => lineOf(at[e.from], cast) ?? lineOf(at[e.to], cast) ?? 'var(--ink)';
  const spread = (list, e, dir) => {
    const colors = new Set(list.map(color));
    // Lines of one colour leave as one line; different colours run side by side.
    if (list.length < 2 || (dir === 'out' && colors.size === 1)) return 0;
    const other = x => at[dir === 'out' ? x.to : x.from].y;
    const order = [...list].sort((a, b) => other(a) - other(b));
    const step = Math.min(gap, (gap * 3.4) / list.length);
    return (order.indexOf(e) - (list.length - 1) / 2) * step;
  };
  return edges.map(e => {
    const a = at[e.from], b = at[e.to], outs = outgoing({ edges }, a.id), ins = incoming({ edges }, b.id);
    const from = { x: a.x * kx, y: a.y * ky + spread(outs, e, 'out') }, to = { x: b.x * kx, y: b.y * ky + spread(ins, e, 'in') };
    const pts = track(from, to, outs.length > 1 ? 'from' : ins.length > 1 ? 'to' : 'mid', clear);
    const i = Math.floor((pts.length - 1) / 2);
    return { e, d: curve(pts, r), color: color(e), mid: { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 } };
  });
}

function Marker({ n, cast, step }) {
  const agents = stepAgents(n).map(id => agentOf(id, cast));
  const lead = n.agentId && agents[0];
  switch (n.type) {
    case 'start': return html`<span class="stop start"></span>`;
    case 'output': return html`<span class="stop end"></span>`;
    case 'router': return html`<span class="junction"><${Icon} name="workflows" size=${17} /></span>`;
    case 'approval': return html`<span class=${`signal ${step?.route ?? step?.status ?? ''}`}><i></i><i></i><i></i></span>`;
    case 'flow': return html`<span class="nested"><${Icon} name="nested" size=${20} /></span>`;
    default: {
      if (!lead) return html`<span class="bullet blank" style="--s:38px">?</span>`;
      return html`<span class=${`stack ${n.type}`}>${n.type === 'map' && html`<${Bullet} agent=${lead} size=${38} /><${Bullet} agent=${lead} size=${38} />`}<${Bullet} agent=${lead} size=${38} />
        ${n.type === 'refine' && agents[1] && html`<${Bullet} agent=${agents[1]} size=${24} />`}</span>`;
    }
  }
}

function Under({ n, cast, step, now }) {
  if (step) {
    const t = step.startedAt && span((step.endedAt ?? now) - step.startedAt);
    if (step.status === 'waiting') return 'Waiting for you';
    if (step.status === 'failed') return 'Failed';
    if (step.status === 'skipped') return 'Not needed';
    if (step.status === 'cancelled') return 'Stopped';
    if (['start', 'output', 'approval'].includes(n.type)) return step.status === 'done' ? (step.route === 'rejected' ? 'Rejected' : 'Done') : '';
    if (step.reused) return 'Kept';
    return `${t}${step.cost ? ` · ${money(step.cost)}` : ''}`;
  }
  if (n.type === 'team') return html`<span class="crew">${(n.memberIds ?? []).map(id => html`<${Bullet} key=${id} agent=${agentOf(id, cast)} size=${18} />`)}</span>`;
  if (n.type === 'agent') return n.agentId ? agentOf(n.agentId, cast).name : 'No agent yet';
  return STEP_TYPES[n.type].label;
}

const BADGE = { done: 'check', failed: 'cross', waiting: 'bang', cancelled: 'stop' };

/** Everything on the map at its natural size. Shared by the run view and the editor. */
export function Plane({ graph, cast, steps, selected, onSelect, handlers = {}, now, ghost }) {
  const lines = useMemo(() => drawLines(graph, cast), [graph, cast]);
  return html`<svg class="tracks" width="1" height="1">
      ${lines.map(l => {
        const state = steps ? lineState(l.e, steps) : 'open';
        return html`<g key=${l.e.id} class=${`line ${state} ${selected === l.e.id ? 'picked' : ''}`} style=${`--c:${l.color}`}>
          ${handlers.edge && html`<path class="grab" d=${l.d} onPointerDown=${ev => handlers.edge(ev, l.e)} />`}
          <path class="rail" d=${l.d} />${state === 'live' && html`<path class="train" d=${l.d} pathLength="100" />`}</g>`;
      })}
      ${ghost && html`<path class="ghost" d=${`M${ghost.from.x} ${ghost.from.y}L${ghost.to.x} ${ghost.to.y}`} />`}
    </svg>
    ${lines.filter(l => l.e.when && graph.nodes.find(n => n.id === l.e.from)?.type === 'router' || l.e.when === 'rejected').map(l => html`<span key=${l.e.id} class=${`route ${steps ? lineState(l.e, steps) : 'open'}`} style=${`left:${l.mid.x}px;top:${l.mid.y}px`}>${l.e.when === 'rejected' ? 'Rejected' : l.e.when}</span>`)}
    ${graph.nodes.map(n => {
      const step = steps?.[n.id];
      const state = steps ? step?.status ?? 'ahead' : '';
      return html`<button type="button" key=${n.id} data-node=${n.id} class=${`station t-${n.type} ${state} ${selected === n.id ? 'picked' : ''}`} style=${`left:${n.x}px;top:${n.y}px`}
        aria-pressed=${selected === n.id} onClick=${() => onSelect?.(n.id)} onPointerDown=${handlers.node && (ev => handlers.node(ev, n))} onKeyDown=${handlers.key && (ev => handlers.key(ev, n))}>
        <span class="mark"><${Marker} n=${n} cast=${cast} step=${step} />${BADGE[state] && !['start', 'output', 'approval'].includes(n.type) && html`<b class=${`badge is-${state}`}><${Icon} name=${BADGE[state]} size=${11} /></b>`}</span>
        <strong>${n.name || 'Unnamed'}</strong><em><${Under} n=${n} cast=${cast} step=${step} now=${now} /></em>
        ${handlers.port && n.type !== 'output' && html`<i class="port" title="Drag to another step to connect" onPointerDown=${ev => handlers.port(ev, n)}><${Icon} name="right" size=${12} /></i>`}</button>`;
    })}`;
}

export const bounds = g => {
  const xs = g.nodes.map(n => n.x), ys = g.nodes.map(n => n.y);
  return { left: Math.min(...xs) - 80, top: Math.min(...ys) - 44, right: Math.max(...xs) + 80, bottom: Math.max(...ys) + 84 };
};

/** A map that fits its width, and scrolls sideways where it would become too small to read. */
export function RunMap({ graph, cast, steps, selected, onSelect, live }) {
  const box = useRef();
  const [width, setWidth] = useState(0);
  const now = useNow(live);
  useLayoutEffect(() => { const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width)); ro.observe(box.current); return () => ro.disconnect(); }, []);
  const b = useMemo(() => bounds(graph), [graph]);
  const w = b.right - b.left, h = b.bottom - b.top, k = width ? Math.min(1.1, Math.max(0.72, width / w)) : 1;
  const running = graph.nodes.find(n => ['running', 'waiting'].includes(steps?.[n.id]?.status));
  useEffect(() => { const el = box.current; if (running && w * k > el.clientWidth) el.scrollTo({ left: (running.x - b.left) * k - el.clientWidth / 2, behavior: 'smooth' }); }, [running?.id, width]);
  return html`<div class="runmap" ref=${box}><div style=${`width:${w * k}px;height:${h * k}px`}><div class="plane" style=${`transform:scale(${k}) translate(${-b.left}px,${-b.top}px)`}>
    <${Plane} graph=${graph} cast=${cast} steps=${steps} selected=${selected} onSelect=${onSelect} now=${now} /></div></div></div>`;
}

/** A small map without labels for lists. */
export function MiniMap({ graph, cast, steps }) {
  const o = { kx: 0.22, ky: 0.2, clear: 12, gap: 4, r: 7 };
  const lines = useMemo(() => drawLines(graph, cast, o), [graph, cast]);
  if (!graph.nodes.length) return null;
  const xs = graph.nodes.map(n => n.x * o.kx), ys = graph.nodes.map(n => n.y * o.ky);
  const [l, t, r, b] = [Math.min(...xs) - 9, Math.min(...ys) - 9, Math.max(...xs) + 9, Math.max(...ys) + 9];
  return html`<svg class="minimap" viewBox=${`${l} ${t} ${r - l} ${b - t}`} width=${r - l} height=${b - t} preserveAspectRatio="xMinYMid" aria-hidden="true">
    ${lines.map(x => { const s = steps ? lineState(x.e, steps) : 'open'; return html`<path key=${x.e.id} class=${`rail ${s}`} d=${x.d} style=${`--c:${x.color}`} />`; })}
    ${graph.nodes.map(n => { const s = steps?.[n.id]?.status, c = lineOf(n, cast); return html`<circle key=${n.id} class=${steps ? s ?? 'ahead' : ''} cx=${n.x * o.kx} cy=${n.y * o.ky} r=${c ? 5 : 4.5} style=${`--c:${c ?? 'var(--paper)'};--e:${c ? 'var(--paper)' : 'var(--ink)'}`} />`; })}</svg>`;
}
