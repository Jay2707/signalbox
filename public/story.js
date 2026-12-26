// What the railway shows at any moment of a run, worked out from the run alone, so that the live view and replay agree.
import { incoming } from './shared/graph.js';

export const TRAVEL = 2600; // ms a train takes from one station to the next
const STOP = 350; // ms a train stands before it goes on, even when the step was quicker than the trip

/** Whether work went down this line. A failed step only passes work on when it is set to carry on. */
export const passed = (e, steps) => {
  const a = steps[e.from], b = steps[e.to];
  return Boolean(a) && (a.status === 'done' || (a.status === 'failed' && Boolean(b?.startedAt))) && (!e.when || e.when === a.route);
};

/** 'ahead', 'open' (work passed), 'live' (work is being done at its end) or 'closed' (not taken). */
export function lineState(e, steps) {
  const a = steps[e.from];
  if (a?.status === 'skipped' || (a?.status === 'done' && !passed(e, steps))) return 'closed';
  if (!passed(e, steps)) return 'ahead';
  return steps[e.to]?.status === 'running' ? 'live' : 'open';
}

/**
 * When each train leaves and arrives: { edgeId: [leaves, arrives] }, only for lines that carried work.
 * Steps can finish faster than a train travels, so a train never leaves before the one that brought the work is in.
 */
export function timetable(graph, steps) {
  const edges = {}, ready = {};
  const visit = id => {
    if (id in ready) return ready[id];
    ready[id] = -Infinity; // a loop in a half-drawn graph ends here
    const step = steps[id];
    let there = -Infinity;
    for (const e of incoming(graph, id)) {
      const leaves = visit(e.from);
      if (!passed(e, steps)) continue;
      edges[e.id] = [leaves, leaves + TRAVEL];
      there = Math.max(there, leaves + TRAVEL);
    }
    return (ready[id] = step?.reused ? -Infinity : Math.max(step?.endedAt ?? -Infinity, there + STOP));
  };
  graph.nodes.forEach(n => visit(n.id));
  return edges;
}

/** The steps of a run as they stood at time `t`. */
export function stepsAt(run, t) {
  const out = {};
  for (const n of run.graph.nodes) {
    const s = run.steps[n.id];
    if (!s) continue;
    if (s.status === 'skipped') {
      // Skipped steps carry no times: they are settled once everything before them is.
      const before = incoming(run.graph, n.id).map(e => run.steps[e.from]);
      if (before.every(b => !b || b.status === 'skipped' || (b.endedAt ?? 0) <= t)) out[n.id] = s;
    } else if (s.reused || (s.endedAt ?? Infinity) <= t) out[n.id] = s;
    else if (s.startedAt <= t) out[n.id] = { status: n.type === 'approval' ? 'waiting' : 'running', startedAt: s.startedAt, attempts: s.attempts, childId: s.childId };
  }
  return out;
}

/** How long a replay of this run lasts: its last train still has to come in. */
export const lastMoment = (run, now = Date.now()) => Math.max(run.endedAt ?? now, ...Object.values(timetable(run.graph, run.steps)).map(([, there]) => there).filter(Number.isFinite));

const PAUSE = 1500;
/** The stretches of a run in which something happened, as [from, to]. Waiting for a person counts as a short pause. */
export function stretches(run, now = Date.now()) {
  const all = Object.values(timetable(run.graph, run.steps)).filter(x => x.every(Number.isFinite)).map(([a, b]) => [a, b]);
  for (const n of run.graph.nodes) {
    const s = run.steps[n.id];
    if (!s?.startedAt || s.reused) continue;
    const to = s.endedAt ?? now;
    all.push([s.startedAt, n.type === 'approval' ? Math.min(to, s.startedAt + PAUSE) : to]);
  }
  const out = [];
  for (const [a, b] of all.filter(x => x[0] <= now).sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out.length ? out : [[run.startedAt, run.endedAt ?? now]];
}

/** A time axis on which waiting takes little room: `pos(t)` is 0 to 1, `time(pos)` goes back, `busy` is its length in ms. */
export function axis(run, now) {
  const busy = stretches(run, now), total = busy.reduce((s, [a, b]) => s + b - a, 0) || 1, parts = [];
  busy.forEach(([a, b], i) => {
    if (i) parts.push([busy[i - 1][1], a, Math.min(a - busy[i - 1][1], total * 0.04)]);
    parts.push([a, b, b - a]);
  });
  const size = parts.reduce((s, p) => s + p[2], 0) || 1, first = parts[0][0], end = parts.at(-1)[1];
  let at = 0;
  for (const p of parts) { p.push(at / size); at += p[2]; }
  return {
    first, end, busy: total, stretches: busy,
    pos: t => { if (t <= first) return 0; if (t >= end) return 1; const p = parts.find(x => t <= x[1]); return p[3] + ((t - p[0]) / (p[1] - p[0] || 1)) * (p[2] / size); },
    time: q => { if (q <= 0) return first; if (q >= 1) return end; const p = parts.findLast(x => x[3] <= q); return p[0] + ((q - p[3]) / (p[2] / size || 1)) * (p[1] - p[0]); },
  };
}

/** What a step was writing or doing at time `t`: finished text is played back at an even pace. */
export function wordsAt(events, nodeId, t) {
  const own = events.filter(e => e.nodeId === nodeId), next = own.findIndex(e => e.at > t);
  const last = own[(next < 0 ? own.length : next) - 1], coming = next < 0 ? null : own[next];
  if (coming?.type === 'text' && last && !/^\s*\{/.test(coming.text)) return coming.text.slice(0, Math.ceil(coming.text.length * ((t - last.at) / (coming.at - last.at || 1))));
  return last?.type === 'tool' ? last : last?.type === 'text' ? last.text : '';
}

/** The end of what an agent writes, short enough for the tape above its station. Every paragraph starts the tape anew. */
export function tapeLine(text) {
  const last = String(text ?? '').split(/\n\s*\n/).filter(x => x.trim()).at(-1) ?? '';
  const t = last.replace(/^[ |:-]+$/gm, '').replace(/\]\([^)]*\)?|https?:\S+|[#*_`|>[\]]|-{2,}/g, '').replace(/\s+/g, ' ').trim();
  return t.length > 40 ? `…${t.slice(t.indexOf(' ', t.length - 40) + 1)}` : t;
}
