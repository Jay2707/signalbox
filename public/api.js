// Talks to the server and keeps a live copy of its data. In the demo the "server" runs in this page instead.
import { useEffect, useReducer, useState } from './vendor/standalone.module.js';
import { rowName } from './format.js';

export const DEMO = Boolean(globalThis.SIGNALBOX_DEMO);
const transport = DEMO ? (await import('./demo.js')).transport : {
  async call(method, path, body) {
    const res = await fetch(`/api/${path}`, { method, headers: { 'content-type': 'application/json' }, ...(method !== 'GET' && { body: JSON.stringify(body ?? {}) }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error ?? 'The server did not answer.'), data);
    return data;
  },
  listen(onMessage, onOpen, onLost) {
    const es = new EventSource('/api/events');
    es.onmessage = e => onMessage(JSON.parse(e.data));
    es.onopen = onOpen;
    es.onerror = onLost;
  },
};

export const api = {
  get: path => transport.call('GET', path),
  post: (path, body) => transport.call('POST', path, body),
  put: (path, body) => transport.call('PUT', path, body),
  del: path => transport.call('DELETE', path),
};

const COLS = ['agents', 'workflows', 'runs', 'approvals', 'triggers', 'memories', 'evals', 'servers', 'groups', 'settings'];
export const store = { ready: false, online: true, provider: {}, tools: [], models: [], colors: [], ...Object.fromEntries(COLS.map(c => [c, new Map()])) };
// Open run pages register here to receive log events and text as it is written.
export const watchers = new Set();

const subs = new Set();
let queued = false, version = 0;
export function changed() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; version++; subs.forEach(fn => fn()); });
}
/** Re-renders the component when shared data changes. */
export function useStore() {
  const [, tick] = useReducer(n => n + 1, 0);
  const seen = version;
  // Data can arrive between the first render and this effect.
  useEffect(() => { subs.add(tick); if (seen !== version) tick(); return () => subs.delete(tick); }, []);
  return store;
}

async function load() {
  const s = await api.get('state');
  for (const c of COLS) store[c] = new Map(s[c].map(d => [d.id, d]));
  Object.assign(store, { provider: s.provider, tools: s.tools, models: s.models, colors: s.colors, ready: true, online: true });
  changed();
}

export function connect() {
  let dropped = true;
  transport.listen(m => {
    if (m.type === 'put') store[m.col]?.set(m.doc.id, m.doc);
    else if (m.type === 'del') store[m.col]?.delete(m.id);
    else if (m.type === 'provider') store.provider = m.provider;
    else { watchers.forEach(fn => fn(m)); return; }
    changed();
  }, () => { if (dropped) load().catch(e => { store.error = e.message; changed(); }); dropped = false; }, () => { dropped = true; store.online = false; changed(); });
}

export const settings = () => store.settings.get('main') ?? {};
export const list = (col, by = (a, b) => b.at - a.at) => [...store[col].values()].sort(by);
export const byName = (a, b) => a.name.localeCompare(b.name);
export const newestRun = (a, b) => b.startedAt - a.startedAt;
export const active = r => ['queued', 'running', 'waiting'].includes(r.status);
/** Runs a person would look for: not the inner runs of a workflow step, nor one-off judge calls. */
export const mainRuns = () => list('runs', newestRun).filter(r => !r.parentId && r.graph.nodes.length);
/** A race or a list as one row among the runs, with the state of all its runs together. */
export function groupRow(g) {
  const own = g.entries.map(e => store.runs.get(e.runId)).filter(Boolean), has = (...s) => own.some(r => s.includes(r.status));
  if (!own.length) return null;
  const done = own.filter(r => r.status === 'done').length, busy = own.some(active);
  return {
    id: g.id, to: `${g.kind}-${g.id}`, name: g.name, workflowId: g.workflowId, trigger: g.kind, graph: own[0].graph, cast: own[0].cast, steps: {}, simulated: own[0].simulated,
    input: g.kind === 'race' ? g.input : `${own.length} rows, from “${rowName(own[0].input).slice(0, 60)}”`, count: `${done} of ${own.length}`,
    status: has('waiting') ? 'waiting' : busy ? 'running' : done === own.length ? 'done' : has('failed') ? 'failed' : has('cancelled') ? 'cancelled' : 'rejected',
    startedAt: g.at, endedAt: busy ? null : Math.max(...own.map(r => r.endedAt)), cost: own.reduce((s, r) => s + r.cost, 0), output: own.map(r => r.output ?? '').join('\n'),
  };
}
/** Runs as people think of them: a race or a list counts once, its runs are found inside. */
export const grouped = () => [...mainRuns().filter(r => !store.groups.has(r.groupId)), ...[...store.groups.values()].map(groupRow).filter(Boolean)].sort(newestRun);
export const pending = () => list('approvals').filter(a => a.status === 'pending');

export function useNow(on = true, every = 1000) {
  const [now, set] = useState(Date.now());
  useEffect(() => { if (!on) return; set(Date.now()); const t = setInterval(() => set(Date.now()), every); return () => clearInterval(t); }, [on, every]);
  return on ? now : Date.now();
}

/** The current page as [view, id], from addresses such as #runs or #run-abc. */
export function useRoute() {
  const read = () => { const [view, ...id] = decodeURIComponent(location.hash.slice(1)).split('-'); return [view || 'home', id.join('-')]; };
  const [route, set] = useState(read);
  useEffect(() => { const fn = () => set(read()); addEventListener('hashchange', fn); return () => removeEventListener('hashchange', fn); }, []);
  return route;
}
/** Small choices kept in this browser. */
export const remember = (k, v) => { try { if (v === undefined) return localStorage[k]; localStorage[k] = v; } catch { /* storage may be off */ } };
export const go = to => { location.hash = to; };
