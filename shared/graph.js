// Workflow graph rules shared by the engine and the browser: step types, validation, templating, layout.

export const STEP_TYPES = {
  start: { label: 'Start', hint: 'Where the run input enters' },
  agent: { label: 'Agent', hint: 'One agent does one job' },
  team: { label: 'Team', hint: 'A lead agent delegates to members as it sees fit' },
  refine: { label: 'Refine', hint: 'One agent drafts, another critiques, until it passes' },
  map: { label: 'For each', hint: 'Runs an agent on every item of a list, in parallel' },
  router: { label: 'Router', hint: 'Sends the work down one of several lines' },
  approval: { label: 'Approval', hint: 'Stops until a person decides' },
  flow: { label: 'Workflow', hint: 'Runs another workflow as one step' },
  output: { label: 'Output', hint: 'The result of the run' },
};

export const incoming = (g, id) => g.edges.filter(e => e.to === id);
export const outgoing = (g, id) => g.edges.filter(e => e.from === id);

function reach(g, id, next) {
  const seen = new Set();
  const stack = [id];
  while (stack.length) for (const n of next(stack.pop())) if (!seen.has(n)) { seen.add(n); stack.push(n); }
  return seen;
}
export const upstream = (g, id) => reach(g, id, n => incoming(g, n).map(e => e.from));
export const downstream = (g, id) => reach(g, id, n => outgoing(g, n).map(e => e.to));

/** Every agent id a step uses, lead first. */
export const stepAgents = n =>
  [n.agentId, n.type === 'refine' && n.criticId, ...(n.type === 'team' ? n.memberIds ?? [] : [])].filter(Boolean);

/** Route names an edge leaving this step may carry. */
export function routesOf(n) {
  if (n.type === 'approval') return ['approved', 'rejected'];
  if (n.type === 'router') return (n.routes ?? []).map(r => r.name).filter(Boolean);
  return [];
}

const REF = /\{\{\s*([^{}]+?)\s*\}\}/g;
export const refsIn = text => [...String(text ?? '').matchAll(REF)].map(m => m[1]);

const promptsOf = n => [n.prompt, n.items, n.message, n.input, n.template, ...(n.routes ?? []).map(r => r.match)];

export function validate(g, { agents = {}, workflows = {}, selfId } = {}) {
  const problems = [];
  const add = (nodeId, message) => problems.push({ nodeId, message });
  const byName = new Map();
  if (g.nodes.filter(n => n.type === 'start').length !== 1) add(null, 'A workflow needs exactly one start step.');
  for (const e of g.edges)
    if (!g.nodes.some(n => n.id === e.from) || !g.nodes.some(n => n.id === e.to)) add(null, 'A line points to a step that no longer exists.');

  for (const n of g.nodes) {
    const key = n.name?.trim().toLowerCase();
    if (!key) add(n.id, 'This step needs a name.');
    else if (byName.has(key)) add(n.id, `Two steps are named “${n.name}”. Names must be unique so prompts can refer to them.`);
    byName.set(key, n);
    if (upstream(g, n.id).has(n.id)) add(n.id, `“${n.name}” is part of a loop. Use a Refine step to repeat work.`);
    if (n.type !== 'start' && !incoming(g, n.id).length) add(n.id, `Nothing leads to “${n.name}”.`);
    if (['agent', 'team', 'refine', 'map'].includes(n.type) && !agents[n.agentId]) add(n.id, `Choose an agent for “${n.name}”.`);
    if (n.type === 'refine' && !agents[n.criticId]) add(n.id, `Choose a critic for “${n.name}”.`);
    if (n.type === 'team' && !(n.memberIds ?? []).some(id => agents[id])) add(n.id, `Add at least one member to the “${n.name}” team.`);
    if (n.type === 'router') {
      const routes = routesOf(n);
      if (routes.length < 2) add(n.id, `“${n.name}” needs at least two routes.`);
      for (const r of routes) if (!outgoing(g, n.id).some(e => e.when === r)) add(n.id, `Route “${r}” of “${n.name}” leads nowhere.`);
      if (n.mode === 'rules' && !(n.routes ?? []).some(r => !r.match)) add(n.id, `Leave one route of “${n.name}” without a match so everything else has somewhere to go.`);
    }
    for (const e of outgoing(g, n.id)) if (e.when && !routesOf(n).includes(e.when)) add(n.id, `A line leaving “${n.name}” uses the unknown route “${e.when}”.`);
    if (n.type === 'router') for (const e of outgoing(g, n.id)) if (!e.when) add(n.id, `A line leaving “${n.name}” has no route.`);
    if (n.type === 'flow') {
      if (!workflows[n.workflowId]) add(n.id, `Choose a workflow for “${n.name}”.`);
      else if (selfId && callsBack(n.workflowId, selfId, workflows)) add(n.id, `“${n.name}” would end up running this same workflow again.`);
    }
  }
  for (const n of g.nodes) {
    const up = new Set([...upstream(g, n.id)].map(id => g.nodes.find(m => m.id === id)?.name?.trim().toLowerCase()));
    for (const ref of promptsOf(n).flatMap(refsIn)) {
      const names = [ref, ref.split('.')[0]].map(s => s.trim().toLowerCase());
      if (names.includes('input') || (n.type === 'map' && names.includes('item')) || names.some(x => up.has(x))) continue;
      add(n.id, `“${n.name}” mentions {{${ref}}}, which is not a step before it.`);
    }
  }
  return problems;
}

function callsBack(from, target, workflows, seen = new Set()) {
  if (from === target) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return (workflows[from]?.nodes ?? []).some(n => n.type === 'flow' && callsBack(n.workflowId, target, workflows, seen));
}

const asJson = v => {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '')); } catch { return undefined; }
};
export const asText = v => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v, null, 2));

/** Fills {{Step name}}, {{input}} and {{input.field}}. `scope` maps lower-case names to values. */
export function render(template, scope) {
  return String(template ?? '').replace(REF, (_, ref) => {
    const key = ref.toLowerCase();
    if (key in scope) return asText(scope[key]);
    const [head, ...path] = ref.split('.');
    let v = asJson(scope[head.trim().toLowerCase()]);
    for (const p of path) v = v?.[p.trim()];
    return asText(v);
  });
}

/** A list from model text: a JSON array, or one item per line with bullets and numbers removed. */
export function toItems(value) {
  const json = asJson(value);
  if (Array.isArray(json)) return json;
  return asText(value).split('\n').map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
}

export const GRID = { x: 240, y: 130 };

/** Left-to-right layered layout. Returns new nodes; the input is not changed. */
export function arrange(g) {
  const depth = {};
  const visit = (id, trail = []) =>
    trail.includes(id) ? 0 : (depth[id] ??= Math.max(-1, ...incoming(g, id).map(e => visit(e.from, [...trail, id]))) + 1);
  g.nodes.forEach(n => visit(n.id));
  const rows = {};
  const columns = [];
  g.nodes.forEach(n => (columns[depth[n.id]] ??= []).push(n));
  for (const col of columns.filter(Boolean)) {
    const wish = n => {
      const up = incoming(g, n.id).map(e => rows[e.from]).filter(r => r != null);
      return up.length ? up.reduce((a, b) => a + b, 0) / up.length : 0;
    };
    const order = col.map(n => [n, wish(n)]).sort((a, b) => a[1] - b[1]);
    const mid = order.reduce((s, [, w]) => s + w, 0) / order.length;
    order.forEach(([n], i) => (rows[n.id] = mid + i - (order.length - 1) / 2));
  }
  const top = Math.min(0, ...Object.values(rows));
  return g.nodes.map(n => ({ ...n, x: 80 + depth[n.id] * GRID.x, y: 80 + Math.round(((rows[n.id] - top) * GRID.y) / 10) * 10 }));
}
