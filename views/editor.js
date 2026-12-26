import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/standalone.module.js';
import { api, byName, go, list, store, useStore } from '../api.js';
import { Action, Area, Bullet, Dialog, Field, Icon, Select, Text, agentOf, confirmDelete, download, toast } from '../ui.js';
import { MiniMap, Plane, bounds } from '../map.js';
import { plural, when } from '../format.js';
import { GRID, STEP_TYPES, arrange, downstream, outgoing, routesOf, upstream, validate } from '../shared/graph.js';
import { useStage } from '../stage.js';
import { Starting } from './workflows.js';

/** Unsaved work by workflow id. It survives moving between pages, not a reload. */
export const drafts = new Map();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const part = ({ name, about, sample, budget, model = null, notify = null, nodes, edges }) => ({ name, about, sample, budget, model, notify, nodes, edges });
const BLANK = { name: 'New workflow', about: '', sample: '', budget: null, nodes: [{ id: 'start', type: 'start', name: 'Input', x: 80, y: 140 }, { id: 'out', type: 'output', name: 'Result', x: 560, y: 140 }], edges: [{ id: 'e1', from: 'start', to: 'out' }] };
const newId = (p, items) => { let i = items.length + 1; while (items.some(x => x.id === p + i)) i++; return p + i; };

export function Editor({ id }) {
  useStore();
  const saved = id === 'new' ? null : store.workflows.get(id);
  const [doc, setDoc] = useState(() => drafts.get(id) ?? (saved ? part(saved) : BLANK));
  const [past, setPast] = useState([]);
  const [future, setFuture] = useState([]);
  const [picked, pick] = useState(null);
  const [dialog, open] = useState(null);
  const [panel, setPanel] = useState(false);
  const dirty = !saved || !same(doc, part(saved));
  useEffect(() => { dirty && (doc !== BLANK) ? drafts.set(id, doc) : drafts.delete(id); }, [doc, dirty]);
  useEffect(() => { const fn = e => dirty && doc !== BLANK && e.preventDefault(); addEventListener('beforeunload', fn); return () => removeEventListener('beforeunload', fn); }, [dirty, doc]);

  /** Changes the workflow. `quiet` leaves out the undo step, for changes that belong to the one before. */
  const change = (next, quiet) => {
    if (!quiet) { setPast(p => [...p.slice(-99), doc]); setFuture([]); }
    setDoc(typeof next === 'function' ? next : { ...doc, ...next });
  };
  const undo = () => { if (past.length) { setFuture(f => [doc, ...f]); setDoc(past.at(-1)); setPast(p => p.slice(0, -1)); } };
  const redo = () => { if (future.length) { setPast(p => [...p, doc]); setDoc(future[0]); setFuture(f => f.slice(1)); } };
  // Typing makes one undo step per field, not one per letter.
  const typing = useRef({});
  const patch = (nid, fields) => {
    const key = nid + Object.keys(fields).join();
    const fresh = typing.current.key !== key || Date.now() - typing.current.at > 1500;
    typing.current = { key, at: Date.now() };
    const old = doc.nodes.find(n => n.id === nid);
    // A renamed step or route keeps its lines and its mentions in prompts.
    let { nodes, edges } = doc;
    if (fields.name != null && old.name) nodes = nodes.map(n => (n.id === nid ? n : retitle(n, old.name, fields.name)));
    change({ nodes: nodes.map(n => (n.id === nid ? { ...n, ...fields } : n)), edges }, !fresh);
  };
  const remove = what => {
    if (doc.nodes.find(n => n.id === what)?.type === 'start') return toast('Every workflow needs its start step.', 'bad');
    change({ nodes: doc.nodes.filter(n => n.id !== what), edges: doc.edges.filter(e => e.id !== what && e.from !== what && e.to !== what) });
    pick(null);
  };
  const link = (edges, from, to) => {
    const n = doc.nodes.find(x => x.id === from), used = outgoing({ edges }, from).map(e => e.when);
    const routes = n ? routesOf(n) : [];
    const route = n?.type === 'approval' ? 'approved' : routes.find(r => !used.includes(r)) ?? routes[0];
    return [...edges, { id: newId('e', edges), from, to, ...(route && { when: route }) }];
  };
  const connect = (from, to) => {
    if (from === to || !to) return;
    const target = doc.nodes.find(n => n.id === to);
    if (target.type === 'start') return toast('Nothing can lead into the start step.', 'bad');
    if (downstream(doc, to).has(from)) return toast('That would make a loop. Use a Refine step to repeat work.', 'bad');
    if (doc.edges.some(e => e.from === from && e.to === to)) return;
    change({ edges: link(doc.edges, from, to) });
  };
  const add = type => {
    const nid = newId('s', doc.nodes);
    const label = STEP_TYPES[type].label;
    let name = label, i = 2;
    while (doc.nodes.some(n => n.name === name)) name = `${label} ${i++}`;
    // The only line on from here, when it runs straight to an output, is one the new step belongs in. Otherwise it branches off.
    const on = picked ? doc.edges.filter(e => e.from === picked) : doc.edges;
    const last = type !== 'output' && on.length === 1 && !on[0].when && doc.nodes.find(n => n.id === on[0].to).type === 'output' ? on[0] : undefined;
    const edge = doc.edges.find(e => e.id === picked) ?? last;
    const from = edge ? doc.nodes.find(n => n.id === edge.from) : doc.nodes.find(n => n.id === picked && n.type !== 'output') ?? null;
    const extra = { router: { mode: 'model', routes: [{ name: 'First' }, { name: 'Second' }] }, refine: { rounds: 3 }, team: { memberIds: [] } }[type];
    const first = list('agents', byName)[0]?.id;
    const node = { id: nid, type, name, ...(['agent', 'team', 'refine', 'map'].includes(type) && { agentId: first }), ...extra, x: (from?.x ?? 80) + GRID.x, y: from?.y ?? 270 };
    let nodes = doc.nodes, edges = doc.edges;
    if (edge) {
      // Inserted into a line: everything after it moves over to make room.
      const after = new Set([edge.to, ...downstream(doc, edge.to)]);
      if (doc.nodes.find(n => n.id === edge.to).x - from.x < GRID.x * 2) nodes = nodes.map(n => (after.has(n.id) ? { ...n, x: n.x + GRID.x } : n));
      edges = [...edges.filter(e => e !== edge), { ...edge, to: nid }];
      edges = [...edges, { id: newId('e', edges), from: nid, to: edge.to, ...(type === 'approval' && { when: 'approved' }), ...(type === 'router' && { when: 'First' }) }];
    } else if (from) edges = link(edges, from.id, nid);
    while (nodes.some(n => Math.abs(n.x - node.x) < 120 && Math.abs(n.y - node.y) < 90)) node.y += GRID.y;
    change({ nodes: [...nodes, node], edges });
    pick(nid);
    setPanel(true);
  };
  const save = async () => {
    const w = id === 'new' ? await api.post('workflows', doc) : await api.put(`workflows/${id}`, doc);
    drafts.delete(id);
    store.workflows.set(w.id, w);
    setDoc(part(w));
    if (id === 'new') go(`workflow-${w.id}`);
    return w;
  };
  const problems = useMemo(() => validate(doc, { agents: Object.fromEntries(store.agents), workflows: Object.fromEntries(store.workflows), selfId: id }), [doc, store.agents.size, store.workflows.size]);

  // A layout effect, so that a key pressed right after a change already sees it.
  useLayoutEffect(() => {
    const key = e => {
      const text = e.target.closest?.('input,textarea,select,dialog');
      const cmd = e.ctrlKey || e.metaKey;
      if (cmd && e.key === 's') { e.preventDefault(); if (dirty) save().then(() => toast('Saved'), err => toast(err.message, 'bad')); }
      else if (text) return;
      else if (cmd && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      else if (cmd && e.key === 'y') { e.preventDefault(); redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && picked) { e.preventDefault(); remove(picked); }
      else if (e.key === 'Escape') pick(null);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  // The line outside is rebuilt once the hands rest.
  const [built, build] = useState(doc);
  useEffect(() => { const t = setTimeout(() => build(doc), 450); return () => clearTimeout(t); }, [doc]);
  useStage({ focus: { line: id, town: false }, draft: { ...built, id }, solo: true, quiet: true, picked, onPick: n => { pick(n); setPanel(Boolean(n)); } });

  if (id !== 'new' && !saved) return html`<main class="sheet" data-cover="right"><h1>Workflow not found</h1><p class="lede">It may have been deleted. <a href="#workflows">See all workflows</a></p></main>`;
  const node = doc.nodes.find(n => n.id === picked), edge = doc.edges.find(e => e.id === picked);
  const deleteAll = async () => { if (await confirmDelete(`Delete ${saved.name}?`, 'Its versions are removed too. Past runs stay.')) { await api.del(`workflows/${id}`); drafts.delete(id); go('workflows'); } };
  const exportIt = async () => download(`${saved.name}.json`, JSON.stringify(await api.get(`workflows/${id}/export`), null, 2));

  return html`<main class="editor"><h1 class="sr">${doc.name}</h1><section class="desk" data-cover="bottom" aria-label="Control desk"><header class="tools">
      <a class="button quiet square" href="#workflows" aria-label="All workflows"><${Icon} name="left" /></a><input class="title" aria-label="Workflow name" value=${doc.name} onInput=${e => { const fresh = typing.current.key !== 'title'; typing.current = { key: 'title', at: Date.now() }; change({ name: e.target.value }, !fresh); }} />
      <span class="save-state">${dirty ? 'Unsaved changes' : `Version ${saved.version}`}</span>
      <div class="acts"><button type="button" class="quiet square" aria-label="Undo" disabled=${!past.length} onClick=${undo}><${Icon} name="undo" /></button><button type="button" class="quiet square" aria-label="Redo" disabled=${!future.length} onClick=${redo}><${Icon} name="redo" /></button>
        <button type="button" class="quiet square" aria-label="Arrange steps" title="Arrange steps" onClick=${() => change({ nodes: arrange(doc) })}><${Icon} name="arrange" /></button>
        ${saved && html`<button type="button" class="quiet square" aria-label="Versions" title="Versions" onClick=${() => open('versions')}><${Icon} name="history" /></button><${Action} class="quiet square" aria-label="Export" title="Export" run=${exportIt}><${Icon} name="download" /><//><${Action} class="quiet square" aria-label="Delete workflow" title="Delete" run=${deleteAll}><${Icon} name="trash" /><//>`}
        <${Action} disabled=${!dirty} run=${save}>Save<//><button type="button" class="go" disabled=${problems.length > 0} title=${problems[0]?.message} onClick=${() => open('run')}><${Icon} name="play" size=${16} />Run</button></div></header>
    <${Canvas} doc=${doc} picked=${picked} pick=${x => { pick(x); setPanel(Boolean(x)); }} change=${change} connect=${connect} />
    <div class="palette-bar" role="toolbar" aria-label="Add a step">${Object.entries(STEP_TYPES).filter(([t]) => t !== 'start').map(([t, s]) => html`<button type="button" key=${t} title=${s.hint} onClick=${() => add(t)}><${Sample} type=${t} /><span>${s.label}</span></button>`)}</div></section>
    <aside class=${`inspector ${panel ? 'open' : ''}`} data-cover="right"><button type="button" class="quiet square closer" aria-label="Close" onClick=${() => setPanel(false)}><${Icon} name="down" /></button>
      ${node ? html`<${Inspector} key=${node.id} n=${node} doc=${doc} patch=${f => patch(node.id, f)} change=${change} connect=${connect} remove=${() => remove(node.id)} pick=${pick} problems=${problems.filter(p => p.nodeId === node.id)} />`
        : edge ? html`<${LinePanel} e=${edge} doc=${doc} change=${change} remove=${() => remove(edge.id)} />`
        : html`<h2>Workflow</h2><${Field} label="What it does"><${Area} rows=${3} value=${doc.about} set=${v => change({ about: v }, true)} /><//><${Field} label="Sample input" hint="Filled in when you press Run, and used by schedules without an input."><${Area} rows=${4} value=${doc.sample} set=${v => change({ sample: v }, true)} /><//>
          <${Field} label="Budget for each run, in US dollars" hint=${`Checked before every model call. Empty uses the default of $${store.settings.get('main').runBudget ?? 'no limit'}.`}><${Text} type="number" min="0.01" step="0.5" value=${doc.budget} set=${v => change({ budget: v === '' ? null : Number(v) }, true)} /><//>
          <${Field} label="Model for every agent" hint="Overrides what the agents are set to, in this workflow only."><${Select} value=${doc.model ?? ''} set=${v => change({ model: v || null })} empty="As each agent is set up" options=${store.models.map(m => [m.id, m.name])} /><//>
          <${Field} label="Send every result to a web address" hint="A POST with JSON when a run ends. Its text field is what chat webhooks show. Exports leave the address out."><${Text} type="url" value=${doc.notify} set=${v => change({ notify: v || null }, true)} placeholder="https://" spellcheck="false" /><//>
          <h3>${problems.length ? plural(problems.length, 'thing') + ' to fix before it can run' : 'Ready to run'}</h3><ul class="problems">${problems.map((p, i) => html`<li key=${i}>${p.nodeId ? html`<button type="button" onClick=${() => pick(p.nodeId)}>${p.message}</button>` : p.message}</li>`)}</ul>
          <p class="muted">Pick a step or a line to change it. Add steps with the bar below: a new step goes after the picked step, or into the picked line.</p>`}</aside>
    ${dialog === 'run' && html`<${Starting} flow=${{ ...doc, id }} before=${async () => { if (dirty) await save(); }} onClose=${() => open(null)} />`}${dialog === 'versions' && html`<${Versions} id=${id} onClose=${() => open(null)} restore=${d => { change(part({ ...d, notify: doc.notify })); open(null); toast('Loaded. Save to make it current.'); }} />`}</main>`;
}

/** Replaces mentions of a renamed step in another step's texts. */
function retitle(n, from, to) {
  const re = new RegExp(`\\{\\{\\s*${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s*[.}])`, 'gi');
  const out = { ...n };
  for (const k of ['prompt', 'items', 'message', 'input', 'template']) if (out[k]) out[k] = out[k].replace(re, () => `{{${to}`);
  return out;
}

const Sample = ({ type }) => ({
  output: html`<span class="stop end"></span>`, router: html`<span class="junction"><${Icon} name="workflows" size=${15} /></span>`, approval: html`<span class="signal"><i></i><i></i><i></i></span>`, flow: html`<span class="nested"><${Icon} name="nested" size=${17} /></span>`,
}[type] ?? html`<span class=${`dots ${type}`}><i></i><i></i><i></i></span>`);

/** The pannable, zoomable drawing area. */
function Canvas({ doc, picked, pick, change, connect }) {
  const box = useRef();
  const [v, setV] = useState({ x: 0, y: 0, k: 1 });
  const [ghost, setGhost] = useState(null);
  const view = useRef(v);
  view.current = v;
  const fit = () => {
    const el = box.current, b = bounds(doc), wide = innerWidth > 900, w = el.clientWidth, h = el.clientHeight;
    const k = Math.min(1.15, Math.max(wide ? 0.35 : 0.62, Math.min(w / (b.right - b.left), h / (b.bottom - b.top))));
    setV({ k, x: Math.max((w - (b.right + b.left) * k) / 2, -b.left * k), y: (h - (b.bottom + b.top) * k) / 2 });
  };
  useEffect(fit, []);
  // A step that was added outside the picture brings the whole line back into it.
  const size = useRef(doc.nodes.length);
  useEffect(() => {
    const more = doc.nodes.length > size.current, b = bounds(doc), o = view.current, el = box.current;
    size.current = doc.nodes.length;
    if (more && (b.right * o.k + o.x > el.clientWidth || b.bottom * o.k + o.y > el.clientHeight)) fit();
  }, [doc.nodes.length]);
  // A picked step moves out from under the panel, which covers the right side or, on small screens, the lower part.
  useEffect(() => {
    const n = doc.nodes.find(x => x.id === picked), el = box.current;
    if (!n) return;
    const w = el.clientWidth, h = Math.min(el.clientHeight, (innerWidth > 900 ? innerHeight : innerHeight - document.querySelector('.inspector').offsetHeight) - el.getBoundingClientRect().top);
    setV(o => { const x = n.x * o.k + o.x, y = n.y * o.k + o.y, near = (at, low, high) => Math.max(low, Math.min(at, Math.max(low, high))); return { ...o, x: o.x + near(x, 90, w - 90) - x, y: o.y + near(y, 50, h - 80) - y }; });
  }, [picked]);
  const zoom = (f, cx = box.current.clientWidth / 2, cy = box.current.clientHeight / 2) => setV(o => { const k = Math.min(2, Math.max(0.3, o.k * f)); return { k, x: cx - ((cx - o.x) * k) / o.k, y: cy - ((cy - o.y) * k) / o.k }; });
  useEffect(() => {
    const el = box.current;
    const wheel = e => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY / 200), e.clientX - r.left, e.clientY - r.top);
      else setV(o => ({ ...o, x: o.x - e.deltaX, y: o.y - e.deltaY }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  /** Follows the pointer until it is released. */
  const drag = (e, move, up) => {
    const start = { x: e.clientX, y: e.clientY };
    let moved = false;
    const on = ev => { const dx = ev.clientX - start.x, dy = ev.clientY - start.y; if (moved || Math.hypot(dx, dy) > 4) { moved = true; move(dx, dy, ev); } };
    const off = ev => { removeEventListener('pointermove', on); removeEventListener('pointerup', off); removeEventListener('pointercancel', off); up?.(ev, moved); };
    addEventListener('pointermove', on); addEventListener('pointerup', off); addEventListener('pointercancel', off);
  };
  const snap = n => Math.round(n / 10) * 10;
  const move = (nid, x, y) => d => ({ ...d, nodes: d.nodes.map(n => (n.id === nid ? { ...n, x: snap(x), y: snap(y) } : n)) });
  const handlers = {
    node: (e, n) => {
      if (e.button) return;
      e.stopPropagation();
      let first = true;
      drag(e, (dx, dy) => { change(move(n.id, n.x + dx / view.current.k, n.y + dy / view.current.k), !first); first = false; });
    },
    port: (e, n) => {
      e.stopPropagation(); e.preventDefault();
      const r = box.current.getBoundingClientRect(), at = ev => ({ x: (ev.clientX - r.left - view.current.x) / view.current.k, y: (ev.clientY - r.top - view.current.y) / view.current.k });
      drag(e, (_, __, ev) => setGhost({ from: n, to: at(ev) }), ev => { setGhost(null); connect(n.id, document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-node]')?.dataset.node); });
    },
    edge: (e, l) => { e.stopPropagation(); pick(l.id); },
    key: (e, n) => {
      const d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
      if (d) { e.preventDefault(); change(move(n.id, n.x + d[0], n.y + d[1])); }
    },
  };
  return html`<div class="canvas" ref=${box} style=${`--gx:${v.x}px;--gy:${v.y}px;--gk:${20 * v.k}px`} onPointerDown=${e => { if (e.button || e.target.closest('button')) return; const o = view.current; drag(e, (dx, dy) => setV({ ...o, x: o.x + dx, y: o.y + dy }), (_, moved) => moved || pick(null)); }}>
    <div class="plane" style=${`transform:translate(${v.x}px,${v.y}px) scale(${v.k})`}><${Plane} graph=${doc} selected=${picked} onSelect=${pick} handlers=${handlers} ghost=${ghost} /></div>
    <div class="zoom"><button type="button" class="square" aria-label="Zoom out" onClick=${() => zoom(0.8)}><${Icon} name="minus" /></button><button type="button" class="square" aria-label="Zoom in" onClick=${() => zoom(1.25)}><${Icon} name="plus" /></button><button type="button" class="square" aria-label="Show everything" onClick=${fit}><${Icon} name="fit" /></button></div></div>`;
}

/** A prompt box with buttons that insert the results of earlier steps. */
function Prompt({ label, hint, value, set, doc, n, rows = 6, item, placeholder }) {
  const box = useRef();
  const before = doc.nodes.filter(x => upstream(doc, n.id).has(x.id) && x.type !== 'start');
  const insert = name => {
    const el = box.current.querySelector('textarea'), t = `{{${name}}}`, at = el.selectionStart ?? el.value.length;
    set(el.value.slice(0, at) + t + el.value.slice(el.selectionEnd ?? at));
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(at + t.length, at + t.length); });
  };
  return html`<div ref=${box}><${Field} label=${label} hint=${hint}><${Area} rows=${rows} value=${value} set=${set} placeholder=${placeholder} /><//>
    <div class="chips" role="group" aria-label="Insert">${[...(item ? ['item'] : []), 'input', ...before.map(b => b.name)].map(x => html`<button type="button" key=${x} onClick=${() => insert(x)}><${Icon} name="plus" size=${13} />${x === 'input' ? 'Run input' : x === 'item' ? 'This item' : x}</button>`)}</div></div>`;
}

const agents = () => list('agents', byName).map(a => [a.id, a.name]);
const PickAgent = ({ label, value, set }) => html`<div class="pick-agent"><${Field} label=${label}><${Select} value=${value} set=${set} empty=${value ? null : 'Choose an agent'} options=${agents()} /><//>${value && html`<a href=${`#agent-${value}`} aria-label="Open agent"><${Bullet} agent=${agentOf(value)} size=${36} /></a>`}</div>`;

function Inspector({ n, doc, patch, change, connect, remove, pick, problems }) {
  const next = outgoing(doc, n.id), rest = doc.nodes.filter(x => x.id !== n.id && x.type !== 'start' && !next.some(e => e.to === x.id) && !downstream(doc, x.id).has(n.id));
  const p = { doc, n };
  const works = ['agent', 'team', 'refine', 'map'].includes(n.type);
  const setRoute = (i, f) => {
    const old = n.routes[i].name;
    // Renaming a route takes its line along.
    change({ nodes: doc.nodes.map(x => (x.id === n.id ? { ...x, routes: n.routes.map((r, k) => (k === i ? { ...r, ...f } : r)) } : x)), edges: f.name == null ? doc.edges : doc.edges.map(e => (e.from === n.id && e.when === old ? { ...e, when: f.name } : e)) });
  };
  return html`<header class="sub"><h2>${STEP_TYPES[n.type].label}</h2>${n.type !== 'start' && html`<button type="button" class="quiet square" aria-label="Delete step" onClick=${remove}><${Icon} name="trash" /></button>`}</header><p class="muted">${STEP_TYPES[n.type].hint}.</p>
    ${problems.map((x, i) => html`<p key=${i} class="alert"><${Icon} name="bang" />${x.message}</p>`)}
    <${Field} label="Name"><${Text} value=${n.name} set=${name => patch({ name })} maxlength="60" /><//>
    ${works && html`<${PickAgent} label=${{ team: 'Lead', refine: 'Writer' }[n.type] ?? 'Agent'} value=${n.agentId} set=${agentId => patch({ agentId })} />`}
    ${n.type === 'refine' && html`<${PickAgent} label="Critic" value=${n.criticId} set=${criticId => patch({ criticId })} />`}
    ${n.type === 'team' && html`<fieldset class="members"><legend>Members</legend>${list('agents', byName).filter(a => a.id !== n.agentId).map(a => html`<label key=${a.id}><input type="checkbox" checked=${n.memberIds?.includes(a.id)} onChange=${e => patch({ memberIds: e.target.checked ? [...(n.memberIds ?? []), a.id] : n.memberIds.filter(x => x !== a.id) })} /><${Bullet} agent=${a} size=${22} />${a.name}</label>`)}</fieldset>`}
    ${n.type === 'map' && html`<${Prompt} ...${p} rows=${2} label="List" hint="A JSON list or one item per line. Empty uses what the step before produced." value=${n.items} set=${items => patch({ items })} />`}
    ${works && html`<${Prompt} ...${p} item=${n.type === 'map'} label=${n.type === 'map' ? 'Task for each item' : 'Task'} hint="Empty passes on what the steps before produced." value=${n.prompt} set=${prompt => patch({ prompt })} />`}
    ${n.type === 'refine' && html`<${Field} label="It passes when"><${Area} rows=${4} value=${n.criteria} set=${criteria => patch({ criteria })} placeholder="Under 200 words. Every claim has a source." /><//><${Field} label="Rounds at most"><${Text} type="number" min="1" max="10" value=${n.rounds ?? 3} set=${v => patch({ rounds: Number(v) || 3 })} /><//>`}
    ${n.type === 'router' && html`<${Field} label="Decided by"><${Select} value=${n.mode ?? 'model'} set=${mode => patch({ mode })} options=${[['model', 'A model that reads the work'], ['rules', 'Words in the work']]} /><//>
      ${n.mode !== 'rules' && html`<${Prompt} ...${p} rows=${3} label="Question" value=${n.prompt} set=${prompt => patch({ prompt })} placeholder="Pick the best route for this." /><${Field} label="Model"><${Select} value=${n.model ?? ''} set=${model => patch({ model })} empty="Default model" options=${store.models.map(m => [m.id, m.name])} /><//>`}
      <fieldset class="routes"><legend>Routes</legend>${n.routes.map((r, i) => html`<div key=${i}><input aria-label="Route name" value=${r.name} onInput=${e => setRoute(i, { name: e.target.value })} /><button type="button" class="quiet square" aria-label=${`Remove ${r.name}`} disabled=${n.routes.length < 3} onClick=${() => change({ nodes: doc.nodes.map(x => (x.id === n.id ? { ...x, routes: n.routes.filter((_, k) => k !== i) } : x)), edges: doc.edges.filter(e => !(e.from === n.id && e.when === r.name)) })}><${Icon} name="close" size=${16} /></button>
        ${n.mode === 'rules' ? html`<input aria-label=${`Words for ${r.name}`} placeholder="Words, separated by commas. Empty: everything else" value=${r.match ?? ''} onInput=${e => setRoute(i, { match: e.target.value })} />` : html`<input aria-label=${`When to take ${r.name}`} placeholder="When to take it" value=${r.about ?? ''} onInput=${e => setRoute(i, { about: e.target.value })} />`}</div>`)}
        <button type="button" class="quiet" onClick=${() => patch({ routes: [...n.routes, { name: `Route ${n.routes.length + 1}` }] })}><${Icon} name="plus" size=${18} />Add a route</button></fieldset>`}
    ${n.type === 'approval' && html`<${Prompt} ...${p} rows=${3} label="Question for the person" value=${n.message} set=${message => patch({ message })} placeholder="Is this ready to send?" /><p class="muted">The person sees the work, can edit it, approve it, reject it or send it back to the step before with comments.</p>`}
    ${n.type === 'flow' && html`<${Field} label="Workflow"><${Select} value=${n.workflowId} set=${workflowId => patch({ workflowId })} empty="Choose a workflow" options=${list('workflows', byName).map(w => [w.id, w.name])} /><//><${Prompt} ...${p} rows=${3} label="Input" hint="Empty passes on what the steps before produced." value=${n.input} set=${input => patch({ input })} />`}
    ${n.type === 'output' && html`<${Prompt} ...${p} label="Text of the result" hint="Empty returns what the steps before produced." value=${n.template} set=${template => patch({ template })} />`}
    ${(works || n.type === 'flow') && html`<div class="pair"><${Field} label="Retries"><${Select} value=${String(n.retries ?? 0)} set=${v => patch({ retries: Number(v) })} options=${['0', '1', '2', '3'].map(x => [x, x === '0' ? 'None' : x])} /><//><${Field} label="If it still fails"><${Select} value=${n.onError ?? 'fail'} set=${onError => patch({ onError })} options=${[['fail', 'Stop the run'], ['continue', 'Carry on']]} /><//></div>`}
    ${n.type !== 'output' && html`<h3>Goes to</h3><ul class="next">${next.map(e => html`<li key=${e.id}><button type="button" class="quiet" onClick=${() => pick(e.id)}>${doc.nodes.find(x => x.id === e.to)?.name}${e.when && html`<span class="tag">${e.when}</span>`}</button><button type="button" class="quiet square" aria-label="Remove line" onClick=${() => change({ edges: doc.edges.filter(x => x !== e) })}><${Icon} name="close" size=${16} /></button></li>`)}</ul>
      ${rest.length > 0 && html`<${Select} aria-label="Connect to a step" value="" set=${to => connect(n.id, to)} empty="Connect to…" options=${rest.map(x => [x.id, x.name])} />`}`}`;
}

function LinePanel({ e, doc, change, remove }) {
  const from = doc.nodes.find(n => n.id === e.from), to = doc.nodes.find(n => n.id === e.to), routes = routesOf(from);
  return html`<header class="sub"><h2>Line</h2><button type="button" class="quiet square" aria-label="Delete line" onClick=${remove}><${Icon} name="trash" /></button></header><p>From <strong>${from.name}</strong> to <strong>${to.name}</strong></p>
    ${routes.length > 0 && html`<${Field} label=${from.type === 'approval' ? 'Taken when the work is' : 'Taken on route'}><${Select} value=${e.when} set=${when => change({ edges: doc.edges.map(x => (x === e ? { ...x, when } : x)) })} options=${routes.map(r => [r, r])} /><//>`}<p class="muted">Add a step from the bar below to put it into this line.</p>`;
}

function Versions({ id, onClose, restore }) {
  const [all, set] = useState(null);
  useEffect(() => { api.get(`workflows/${id}/versions`).then(set, e => toast(e.message, 'bad')); }, []);
  return html`<${Dialog} title="Earlier versions" onClose=${onClose}>${!all ? html`<p>Loading…</p>` : !all.length ? html`<p>There is only one version so far. Saving a change keeps the one before it here.</p>` : html`<ul class="versions">${all.map(v => html`<li key=${v.id}><div><strong>Version ${v.version}</strong><small>${v.doc.name}, ${plural(v.doc.nodes.length, 'step')}, ${when(v.at)}</small></div><${MiniMap} graph=${v.doc} /><button type="button" onClick=${() => restore(v.doc)}>Load</button></li>`)}</ul>`}<//>`;
}
