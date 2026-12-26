// The application behind the HTTP server: collections, runs, triggers, tests, planning. Also runs in a browser for the demo.
import { createEngine, isActive, uid } from './engine.js';
import { STEP_TYPES, arrange, incoming, render, stepAgents } from './graph.js';
import { EFFORTS, MODELS } from './models.js';
import { TOOLS } from './tools.js';
import { nextTime } from './cron.js';
import { COLORS, seed } from './seed.js';
import { simulatedHttp } from './simulated.js';

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (v, name, max = 100_000) => {
  if (v == null) return '';
  if (typeof v !== 'string') fail(422, `${name} must be text.`);
  if (v.length > max) fail(422, `${name} is too long.`);
  return v.trim();
};
const needed = (v, name, max = 120) => text(v, name, max) || fail(422, `${name} is required.`);
const number = (v, name, min, max) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) fail(422, `${name} must be between ${min} and ${max}.`);
  return n;
};
const list = (v, name) => (v == null ? [] : Array.isArray(v) ? v : fail(422, `${name} must be a list.`));
const oneOf = (v, options, name) => (options.includes(v) ? v : fail(422, `${name} must be one of: ${options.join(', ')}.`));
const address = v => (!v ? null : typeof v === 'string' && v.length < 2000 && /^https?:\/\/[^\s/]+\S*$/.test(v.trim()) ? v.trim() : fail(422, 'The address must start with https:// or http://'));
const MOST_LESSONS = 30;
const model = v => (/^claude-[\w.-]+$/.test(v) ? v : fail(422, 'Choose a Claude model.'));

const PLAN_SCHEMA = (() => {
  const s = description => ({ type: 'string', description });
  const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
  const array = items => ({ type: 'array', items });
  return object({
    name: s('Two to five words'), about: s('One sentence'),
    agents: array(object({ name: s('One word'), about: s('What it is good at'), system: s('Its instructions, two to five sentences'), tools: array({ type: 'string', enum: TOOLS.map(t => t.id) }) })),
    steps: array(object({
      name: s('Unique, two to four words'), type: { type: 'string', enum: ['agent', 'team', 'refine', 'map', 'approval'] },
      agent: s('Name of the agent that does the step. Empty for approval.'), second: s('refine only: name of the critic. Otherwise empty.'),
      members: { ...array({ type: 'string' }), description: 'team only: names of the members' },
      prompt: s('The task. Refer to the run input as {{input}}, to an earlier step as {{Step name}}, and in a map step to the current item as {{item}}. For approval, the question to ask.'),
      items: s('map only: where the list comes from, such as {{Step name}}. Otherwise empty.'), criteria: s('refine only: what the draft must meet. Otherwise empty.'),
      after: { ...array({ type: 'string' }), description: 'Names of the steps that must finish first. Empty if it can start at once.' },
    })),
  });
})();

const JUDGEMENT = {
  type: 'object',
  properties: { reason: { type: 'string', description: 'One or two sentences' }, score: { type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, passed: { type: 'boolean' } },
  required: ['reason', 'score', 'passed'], additionalProperties: false,
};

/** Several results for the same input, compared without saying what made them. */
const contest = names => ({
  type: 'object',
  properties: {
    scores: { type: 'array', items: { type: 'object', properties: { entry: { type: 'string', enum: names }, reason: { type: 'string', description: 'One sentence' }, score: JUDGEMENT.properties.score }, required: ['entry', 'reason', 'score'], additionalProperties: false } },
    winner: { type: 'string', enum: names },
  },
  required: ['scores', 'winner'], additionalProperties: false,
});

export function createApp({ db, claude, simulated, http, env = {}, tick = 5000 }) {
  seed(db);
  const listeners = new Set();
  const emit = m => listeners.forEach(fn => fn(m));
  let connection = claude ? { status: 'checking' } : { status: 'missing' };

  const settings = () => db.get('settings', 'main');
  const isSimulated = () => settings().mode === 'simulated' || !claude || (settings().mode === 'auto' && connection.status === 'missing');
  const provider = () => (isSimulated() ? simulated : claude);
  const providerState = () => ({ ...connection, simulated: isSimulated(), canGoLive: Boolean(claude) });
  const reach = (input, signal) => (isSimulated() ? simulatedHttp(input) : http(input, signal));
  const engine = createEngine({ db, provider, emit, env, onEnd: ended, http: (input, signal) => reach(input, signal) });

  async function check() {
    if (claude) connection = await claude.check();
    emit({ type: 'provider', provider: providerState() });
    return providerState();
  }

  // What the browser sees of a document.
  const slim = r => ({ ...r, slim: true, output: r.output?.slice(0, 280) ?? null, steps: Object.fromEntries(Object.entries(r.steps).map(([k, { output, ...s }]) => [k, s])) });
  const view = (col, doc) => (col === 'files' ? { ...doc, content: undefined, size: doc.content.length } : col === 'servers' ? { ...doc, tokenSet: Boolean(doc.tokenEnv && env[doc.tokenEnv]) } : doc);
  db.onChange(c => {
    if (c.col === 'versions') return;
    emit(c.doc ? { ...c, doc: view(c.col, c.doc) } : c);
  });

  const exists = (col, id, name) => db.get(col, id) || fail(422, `Choose a ${name}.`);

  /** Checks and trims what comes in from outside. Unknown fields are dropped. */
  const lesson = (body, source) => ({ id: uid(), text: needed(body, 'Lesson', 600), source: text(source, 'Source', 120) || 'You', at: Date.now() });
  const clean = {
    agents: (b, old) => ({
      name: needed(b.name, 'Name', 40),
      letter: needed(b.letter, 'Letter', 2).toUpperCase(),
      color: /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : COLORS[0],
      about: text(b.about, 'Description', 300), system: text(b.system, 'Instructions'),
      model: model(b.model), effort: oneOf(b.effort, EFFORTS, 'Effort'),
      tools: Object.fromEntries(TOOLS.filter(t => ['auto', 'ask'].includes(b.tools?.[t.id])).map(t => [t.id, t.hosted ? 'auto' : b.tools[t.id]])),
      servers: list(b.servers, 'Servers').filter(id => db.get('servers', id)),
      maxTurns: number(b.maxTurns, 'Turn limit', 1, 200) ?? 20,
      // Lessons have calls of their own, so that saving a form cannot undo one learned in the meantime.
      lessons: old ? old.lessons ?? [] : list(b.lessons, 'Lessons').slice(0, MOST_LESSONS).map(l => lesson(l?.text, l?.source)),
    }),
    workflows: b => ({
      name: needed(b.name, 'Name', 80), about: text(b.about, 'Description', 400), sample: text(b.sample, 'Sample input'),
      budget: number(b.budget, 'Budget', 0.01, 10_000), model: b.model ? model(b.model) : null, notify: address(b.notify),
      nodes: list(b.nodes, 'Steps').map(n => ({ ...cleanStep(n), id: needed(n.id, 'Step id', 40), type: oneOf(n.type, Object.keys(STEP_TYPES), 'Step type'), name: text(n.name, 'Step name', 60), x: Number(n.x) || 0, y: Number(n.y) || 0 })),
      edges: list(b.edges, 'Lines').map(e => ({ id: needed(e.id, 'Line id', 40), from: needed(e.from, 'Line start', 40), to: needed(e.to, 'Line end', 40), ...(e.when && { when: text(e.when, 'Route', 60) }) })),
    }),
    triggers: (b, old) => {
      const kind = oneOf(b.kind, ['schedule', 'webhook', 'after'], 'Kind');
      exists('workflows', b.workflowId, 'workflow');
      let nextAt = null;
      if (kind === 'schedule') {
        try { nextAt = nextTime(needed(b.cron, 'Schedule')); } catch (e) { fail(422, e.message); }
        if (!nextAt) fail(422, 'This schedule never happens.');
      }
      if (kind === 'after') {
        exists('workflows', b.afterId, 'workflow to wait for');
        const leadsTo = from => from === b.afterId || db.all('triggers').some(t => t.kind === 'after' && t.id !== old?.id && t.afterId === from && leadsTo(t.workflowId));
        if (leadsTo(b.workflowId)) fail(422, 'These workflows would start each other without end.');
      }
      return {
        name: needed(b.name, 'Name', 80), kind, workflowId: b.workflowId, input: text(b.input, 'Input'), on: Boolean(b.on),
        ...(kind === 'schedule' ? { cron: b.cron.trim(), nextAt } : kind === 'after' ? { afterId: b.afterId, when: oneOf(b.when, ['done', 'failed', 'any'], 'When') } : { secret: old?.secret ?? globalThis.crypto.randomUUID().replaceAll('-', '') }),
      };
    },
    memories: b => ({ title: needed(b.title, 'Title', 160), text: needed(b.text, 'Text', 20_000), tags: list(b.tags, 'Tags').map(t => text(t, 'Tag', 40)).filter(Boolean), source: text(b.source, 'Source', 120) || 'You' }),
    servers: b => {
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(b.name ?? '')) fail(422, 'Server names use letters, digits, - and _ only.');
      if (!/^https:\/\/\S+$/.test(b.url ?? '')) fail(422, 'The server address must start with https://');
      // Only MCP_ variables can be sent out, so a server entry cannot be used to read other secrets.
      if (b.tokenEnv && !/^MCP_[A-Z0-9_]+$/.test(b.tokenEnv)) fail(422, 'The token variable must start with MCP_ and use capital letters.');
      return { name: b.name, url: b.url, tokenEnv: b.tokenEnv || null };
    },
    evals: b => ({
      name: needed(b.name, 'Name', 80), workflowId: exists('workflows', b.workflowId, 'workflow').id, rubric: needed(b.rubric, 'Rubric', 5000),
      cases: list(b.cases, 'Cases').slice(0, 100).map(c => ({ id: c.id || uid(), input: needed(c.input, 'Case input', 100_000), expect: text(c.expect, 'Expected result', 5000) })),
    }),
  };
  // Step settings are free-form text and ids; anything else is dropped.
  const cleanStep = n => {
    const out = {};
    for (const k of ['agentId', 'criticId', 'workflowId', 'prompt', 'items', 'criteria', 'message', 'input', 'template', 'mode', 'model', 'onError']) if (n[k]) out[k] = text(n[k], k);
    for (const [k, max] of [['retries', 5], ['rounds', 10]]) if (n[k] != null) out[k] = number(n[k], k, 0, max);
    if (n.memberIds) out.memberIds = list(n.memberIds, 'Members').map(String);
    if (n.routes) out.routes = list(n.routes, 'Routes').map(r => ({ name: text(r.name, 'Route', 60), ...(r.about && { about: text(r.about, 'Route', 300) }), ...(r.match && { match: text(r.match, 'Route', 300) }) }));
    return out;
  };

  // Compares what a workflow does: moving steps around or a different key order is not a new version.
  const shape = w => JSON.stringify([w.name, w.about, w.budget, w.model ?? null, w.nodes.map(({ x, y, ...n }) => n), w.edges],
    (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));

  function save(col, id, body) {
    const old = id && db.get(col, id);
    if (id && !old) fail(404, 'Not found.');
    const doc = { ...old, ...clean[col](body, old), id: id ?? uid(), at: Date.now() };
    if (col === 'agents' && db.all('agents').some(a => a.id !== doc.id && a.name.toLowerCase() === doc.name.toLowerCase())) fail(422, `There already is an agent called ${doc.name}.`);
    if (col === 'workflows') {
      doc.version = old?.version ?? 1;
      if (old && shape(old) !== shape(doc)) {
        db.put('versions', { id: `${old.id}.${old.version}`, workflowId: old.id, version: old.version, at: old.at, doc: old });
        doc.version++;
        db.all('versions').filter(v => v.workflowId === old.id).slice(0, -30).forEach(v => db.del('versions', v.id));
      }
    }
    if (col === 'evals') doc.results = old?.results ?? [];
    return db.put(col, doc);
  }

  function removeRun(id) {
    if (isActive(db.get('runs', id) ?? {})) engine.cancel(id);
    for (const r of db.all('runs')) if (r.rootId === id) db.del('runs', r.id);
    for (const c of ['files', 'approvals']) for (const d of db.all(c)) if (d.runId === id) db.del(c, d.id);
    const { groupId } = db.get('runs', id) ?? {};
    db.del('runs', id);
    if (groupId && !db.all('runs').some(r => r.groupId === groupId)) db.del('groups', groupId);
  }

  function fire(trigger, payload) {
    const workflow = db.get('workflows', trigger.workflowId);
    try {
      if (!workflow) throw new Error('The workflow of this trigger was deleted.');
      const input = trigger.input ? render(trigger.input, { input: payload }) : payload || workflow.sample;
      const run = engine.start({ workflow, input, trigger: trigger.kind });
      db.put('triggers', { ...db.get('triggers', trigger.id), lastAt: Date.now(), lastRunId: run.id, lastError: null });
      return run;
    } catch (e) {
      db.put('triggers', { ...db.get('triggers', trigger.id), lastAt: Date.now(), lastError: e.message });
      throw e;
    }
  }

  /** What a finished run sets off: the workflows that wait for it, and a message to the address that wants its result. */
  async function ended(run) {
    if (run.parentId || !run.workflowId || ['test', 'race'].includes(run.trigger) || !['done', 'failed'].includes(run.status)) return;
    const news = run.status === 'done' ? run.output || 'It ended without a result.' : `${run.name} failed: ${run.error}`;
    for (const t of db.all('triggers')) if (t.kind === 'after' && t.on && t.afterId === run.workflowId && ['any', run.status].includes(t.when)) { try { fire(t, news); } catch { /* recorded on the trigger */ } }
    const to = db.get('workflows', run.workflowId)?.notify;
    if (!to) return;
    const { id, name, status, output, error, cost } = run;
    const body = JSON.stringify({ text: status === 'done' ? `${name}\n\n${news}` : news, workflow: name, runId: id, status, output, error, cost });
    const answer = await Promise.resolve().then(() => reach({ method: 'POST', url: to, headers: { 'content-type': 'application/json' }, body })).catch(e => e.message);
    const line = answer.split('\n')[0];
    if (db.get('runs', id)) db.put('runs', Object.assign(run, { sent: { host: new URL(to).host, ok: /^HTTP 2/.test(line), answer: line, at: Date.now() } }));
  }

  /** Starts one workflow several times: a race between models or versions on one input, or a run for each row of a list. */
  function startGroup(b) {
    const kind = oneOf(b.kind, ['race', 'batch'], 'Kind'), race = kind === 'race', id = uid();
    const workflow = db.get('workflows', b.workflowId) ?? fail(404, 'This workflow no longer exists.');
    const rows = list(race ? b.entrants : b.rows, race ? 'Entrants' : 'Rows');
    if (race && (rows.length < 2 || rows.length > 4)) fail(422, 'A race needs two to four trains.');
    if (!race && (!rows.length || rows.length > 100)) fail(422, 'A list needs 1 to 100 rows.');
    const input = race ? needed(b.input, 'Input', 500_000) : null;
    const lanes = rows.map(r => {
      if (!race) return { input: needed(r, 'Row', 100_000) };
      if (r?.model) return { input, model: model(r.model), label: `All on ${MODELS.find(m => m.id === r.model)?.name ?? r.model}` };
      if (!r?.version || r.version === workflow.version) return { input, label: `Version ${workflow.version}, as it is now` };
      const old = db.get('versions', `${workflow.id}.${number(r.version, 'Version', 1, 1e9)}`) ?? fail(404, 'This version is no longer kept.');
      return { input, version: old.version, workflow: old.doc, label: `Version ${old.version}` };
    });
    // Nobody can answer questions fast enough for a race to be fair, so there approvals pass by themselves, as in a test.
    const entries = lanes.map(l => ({ runId: engine.start({ workflow: l.workflow ?? workflow, input: l.input, trigger: kind, groupId: id, unattended: race, ...(l.model && { model: l.model }) }).id, label: l.label ?? null, model: l.model ?? null, version: l.version ?? null }));
    return db.put('groups', { id, kind, workflowId: workflow.id, name: workflow.name, input, entries, verdict: null, at: Date.now() });
  }

  /** Has a model compare the results of a race. It sees letters in a random order, never which model or version made what. */
  async function judge(id) {
    const g = groupOr404(id), runs = g.entries.map(e => db.get('runs', e.runId)).filter(Boolean);
    if (g.kind !== 'race' || runs.some(isActive)) fail(409, 'The race is still on.');
    const done = runs.filter(r => r.status === 'done' && r.output).map(r => [Math.random(), r]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    if (done.length < 2) fail(422, 'There are not two results to compare.');
    const names = done.map((_, i) => 'ABCD'[i]), runOf = name => done[names.indexOf(name)].id;
    const v = await engine.ask({
      name: `Judge a race: ${g.name}`, trigger: 'judge', schema: contest(names),
      agent: { name: 'Judge', system: 'You compare results that different set-ups produced for the same task. Judge how well each does what was asked: correct first, then complete, then clear. Be strict about invented facts, and do not reward length.' },
      prompt: `# Task\n${g.name}: ${db.get('workflows', g.workflowId)?.about ?? ''}\n\n# Input\n${g.input}\n\n${done.map((r, i) => `# Result ${names[i]}\n${r.output}`).join('\n\n')}`,
    });
    return db.put('groups', { ...groupOr404(id), verdict: { by: 'judge', winner: runOf(v.winner), scores: v.scores.map(s => ({ runId: runOf(s.entry), score: s.score, reason: s.reason })), at: Date.now() } });
  }

  /** When a row of a list is run again, the new run takes its place in the list. */
  function again(old, next) {
    const g = db.get('groups', old.groupId);
    if (g?.kind !== 'batch' || next === old) return next;
    db.put('groups', { ...g, entries: g.entries.map(e => (e.runId === old.id ? { ...e, runId: next.id } : e)) });
    return db.put('runs', Object.assign(next, { groupId: g.id }));
  }

  function teach(agentId, body, source) {
    const a = db.get('agents', agentId) ?? fail(404, 'This agent no longer exists.');
    if ((a.lessons?.length ?? 0) >= MOST_LESSONS) fail(422, `${a.name} already keeps ${MOST_LESSONS} lessons. Remove one first.`);
    return db.put('agents', { ...a, lessons: [...(a.lessons ?? []), lesson(body, source)] });
  }

  function onTick() {
    const now = Date.now();
    for (const t of db.all('triggers')) {
      if (t.kind !== 'schedule' || !t.on || !t.nextAt || t.nextAt > now) continue;
      db.put('triggers', { ...t, nextAt: nextTime(t.cron, now) });
      try { fire(t); } catch { /* recorded on the trigger */ }
    }
    const roots = db.all('runs').filter(r => !r.parentId && !isActive(r));
    for (const r of roots.slice(0, Math.max(0, roots.length - settings().keepRuns))) removeRun(r.id);
  }

  /** Runs every case through the workflow, then has a judge score the outputs. */
  async function runEval(id) {
    const e = db.get('evals', id) ?? fail(404, 'Not found.');
    const workflow = exists('workflows', e.workflowId, 'workflow');
    if (!e.cases.length) fail(422, 'Add at least one case first.');
    if (e.results.some(r => !r.endedAt)) fail(409, 'This test is already running.');
    const result = { id: uid(), at: Date.now(), endedAt: null, version: workflow.version, simulated: isSimulated(), rows: e.cases.map(c => ({ caseId: c.id, input: c.input, status: 'running' })) };
    const store = () => { const now = db.get('evals', id); if (now) db.put('evals', { ...now, results: [result, ...now.results.filter(r => r.id !== result.id)].slice(0, 10) }); };
    // Start all runs before answering, so that an invalid workflow is reported to the caller.
    const runs = e.cases.map(c => engine.start({ workflow, input: c.input, trigger: 'test', unattended: true }));
    runs.forEach((r, i) => (result.rows[i].runId = r.id));
    store();
    Promise.all(e.cases.map(async (c, i) => {
      const row = result.rows[i];
      const run = await engine.finished(runs[i].id);
      Object.assign(row, { output: run.output?.slice(0, 2000), cost: run.cost, ms: run.endedAt - run.startedAt });
      if (run.status !== 'done') Object.assign(row, { status: 'failed', reason: run.error ?? `The run was ${run.status}.` });
      else {
        try {
          const verdict = await engine.ask({
            name: `Judge: ${e.name}`, trigger: 'judge', schema: JUDGEMENT,
            agent: { name: 'Judge', system: 'You grade the output of an automated workflow. Judge only against the rubric and the expected result. Be strict about invented facts.' },
            prompt: `# Rubric\n${e.rubric}\n\n# Input\n${c.input}\n\n# Expected\n${c.expect || 'Nothing specific. Use the rubric.'}\n\n# Output\n${run.output}`,
          });
          Object.assign(row, { ...verdict, status: verdict.passed ? 'passed' : 'missed' });
        } catch (err) { Object.assign(row, { status: 'failed', reason: err.message }); }
      }
      store();
    })).then(() => { result.endedAt = Date.now(); store(); });
    return result;
  }

  /** Has a model design a workflow for a goal. Nothing is saved: the result is an import file to review. */
  async function plan(goal) {
    const crew = db.all('agents');
    const p = await engine.ask({
      name: 'Plan a workflow', trigger: 'planner', schema: PLAN_SCHEMA,
      agent: { name: 'Planner', effort: 'high', system: 'You design small workflows of AI agents. Use as few steps as the goal needs. Run independent work in parallel. Use an existing agent wherever one fits and create a new one only when none does. Add an approval step before anything is sent or published. Give each step a prompt that names exactly what it needs.' },
      prompt: `Design a workflow that can be run again with a different input each time.\n\n# Goal\n${needed(goal, 'Goal', 5000)}\n\n# Existing agents\n${crew.map(a => `- ${a.name}: ${a.about}`).join('\n')}\n\n# Tools a new agent can have\n${TOOLS.map(t => `- ${t.id}: ${t.about}`).join('\n')}\n\n# Step types\n- agent: one agent does one job\n- team: a lead agent delegates to members\n- refine: an agent drafts and a critic sends it back until it meets the criteria\n- map: runs an agent on every item of a list\n- approval: waits for a person`,
    });
    const fresh = p.agents.filter(a => !crew.some(c => c.name.toLowerCase() === a.name.toLowerCase())).map((a, i) => ({
      id: uid(), name: a.name, letter: a.name[0].toUpperCase(), color: COLORS[(crew.length + i) % COLORS.length], about: a.about, system: a.system,
      model: settings().model, effort: 'medium', servers: [], maxTurns: 20,
      tools: Object.fromEntries(a.tools.map(t => [t, TOOLS.find(x => x.id === t)?.ask ? 'ask' : 'auto'])),
    }));
    const find = name => [...crew, ...fresh].find(a => a.name.toLowerCase() === name.trim().toLowerCase())?.id;
    const ids = Object.fromEntries(p.steps.map((s, i) => [s.name.toLowerCase(), `s${i + 1}`]));
    const nodes = [{ id: 'start', type: 'start', name: 'Input' }, ...p.steps.map(s => ({
      id: ids[s.name.toLowerCase()], type: s.type, name: s.name,
      ...(s.type === 'approval' ? { message: s.prompt } : { agentId: find(s.agent), prompt: s.prompt }),
      ...(s.type === 'refine' && { criticId: find(s.second), criteria: s.criteria, rounds: 3 }),
      ...(s.type === 'team' && { memberIds: s.members.map(find).filter(Boolean) }), ...(s.type === 'map' && { items: s.items }),
    })), { id: 'out', type: 'output', name: 'Result' }];
    const edges = [];
    const join = (from, to) => edges.push({ id: `e${edges.length + 1}`, from, to, ...(nodes.find(n => n.id === from)?.type === 'approval' && { when: 'approved' }) });
    for (const s of p.steps) {
      const before = s.after.map(a => ids[a.toLowerCase()]).filter(Boolean);
      (before.length ? before : ['start']).forEach(b => join(b, ids[s.name.toLowerCase()]));
    }
    nodes.filter(n => n.id !== 'out' && !edges.some(e => e.from === n.id)).forEach(n => join(n.id, 'out'));
    const used = new Set(nodes.flatMap(stepAgents));
    return { signalbox: 1, workflow: { name: p.name, about: p.about, sample: '', budget: null, nodes: arrange({ nodes, edges }), edges }, agents: [...crew, ...fresh].filter(a => used.has(a.id)), fresh: fresh.map(a => a.id) };
  }

  /** Adds a workflow and the agents it needs from an export file. Agents that already exist by name are reused. */
  function importBundle(b) {
    if (b?.signalbox !== 1 || !b.workflow) fail(422, 'This is not a Signalbox workflow file.');
    const map = {};
    for (const a of list(b.agents, 'Agents')) map[a.id] = (db.all('agents').find(x => x.name.toLowerCase() === a.name?.toLowerCase()) ?? save('agents', null, { ...a, servers: [] })).id;
    const nodes = list(b.workflow.nodes, 'Steps').map(n => ({ ...n, ...(n.agentId && { agentId: map[n.agentId] }), ...(n.criticId && { criticId: map[n.criticId] }), ...(n.memberIds && { memberIds: n.memberIds.map(m => map[m]).filter(Boolean) }) }));
    return save('workflows', null, { ...b.workflow, nodes });
  }

  function stats(days) {
    const today = new Date().setHours(0, 0, 0, 0);
    const day = t => Math.round((today - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
    const sim = isSimulated();
    const runs = db.all('runs').filter(r => !r.parentId && r.simulated === sim && day(r.startedAt) < days);
    const series = Array.from({ length: days }, (_, i) => ({ date: new Date(new Date(today).setDate(new Date(today).getDate() - (days - 1 - i))).getTime(), cost: 0, runs: 0, failed: 0 }));
    const agents = {};
    for (const r of runs) {
      const s = series[days - 1 - day(r.startedAt)];
      s.cost += r.cost; s.runs++; if (r.status === 'failed') s.failed++;
      for (const n of r.graph.nodes) {
        const st = r.steps[n.id];
        if (!st?.cost || !n.agentId) continue;
        const a = (agents[n.agentId] ??= { id: n.agentId, cost: 0, steps: 0 });
        a.cost += st.cost; a.steps++;
      }
    }
    const ended = runs.filter(r => r.endedAt && r.graph.nodes.length);
    const times = ended.filter(r => r.status === 'done').map(r => r.endedAt - r.startedAt).sort((a, b) => a - b);
    return {
      series, simulated: sim, agents: Object.values(agents).sort((a, b) => b.cost - a.cost), runs: runs.filter(r => r.graph.nodes.length).length, cost: runs.reduce((s, r) => s + r.cost, 0),
      done: ended.filter(r => r.status === 'done').length, failed: ended.filter(r => r.status === 'failed').length, median: times[Math.floor(times.length / 2)] ?? null, today: engine.spentToday(),
    };
  }

  const runOr404 = id => db.get('runs', id) ?? fail(404, 'This run no longer exists.');
  const groupOr404 = id => db.get('groups', id) ?? fail(404, 'This race or list no longer exists.');
  const stepIn = (id, step) => (runOr404(id).graph.nodes.some(n => n.id === step) ? step : fail(422, 'That step is not part of this run.'));
  const routes = [
    ['GET', /^state$/, () => ({
      ...Object.fromEntries(['agents', 'workflows', 'triggers', 'memories', 'evals', 'servers', 'groups'].map(c => [c, db.all(c).map(d => view(c, d))])),
      runs: db.all('runs').slice(-300).map(slim),
      approvals: db.all('approvals').slice(-200),
      settings: [settings()], provider: providerState(), tools: TOOLS.map(({ id, label, about, hosted, ask }) => ({ id, label, about, hosted, ask })), models: MODELS, colors: COLORS,
    })],
    ['GET', /^stats$/, (_, __, q) => stats(number(q.days, 'Days', 1, 90) ?? 14)],
    ['POST', /^provider\/check$/, check],
    ['PUT', /^settings$/, (_, b) => {
      const old = settings();
      db.put('settings', {
        ...old, mode: oneOf(b.mode ?? old.mode, ['auto', 'simulated'], 'Mode'), model: model(b.model ?? old.model), parallel: number(b.parallel, 'Parallel calls', 1, 50) ?? old.parallel,
        runBudget: number(b.runBudget, 'Run budget', 0.01, 10_000), dailyBudget: number(b.dailyBudget, 'Daily budget', 0.01, 100_000), keepRuns: number(b.keepRuns, 'Kept runs', 10, 100_000) ?? old.keepRuns,
        season: b.season ? oneOf(b.season, ['winter', 'spring', 'summer', 'autumn'], 'Season') : null,
      });
      emit({ type: 'provider', provider: providerState() });
      return settings();
    }],
    ['POST', /^plan$/, (_, b) => plan(b.goal)],
    ['POST', /^import$/, (_, b) => importBundle(b)],
    ['POST', /^workflows\/([\w-]+)\/run$/, ([id], b) => engine.start({ workflow: db.get('workflows', id) ?? fail(404, 'This workflow no longer exists.'), input: needed(b.input, 'Input', 500_000) })],
    ['GET', /^workflows\/([\w-]+)\/versions$/, ([id]) => db.all('versions').filter(v => v.workflowId === id).reverse()],
    ['GET', /^workflows\/([\w-]+)\/export$/, ([id]) => {
      const { name, about, sample, budget, model, nodes, edges } = db.get('workflows', id) ?? fail(404, 'This workflow no longer exists.');
      const agents = [...new Set(nodes.flatMap(stepAgents))].map(a => db.get('agents', a)).filter(Boolean).map(({ at, servers, ...a }) => a);
      return { signalbox: 1, workflow: { name, about, sample, budget, model, nodes, edges }, agents };
    }],
    ['POST', /^agents\/([\w-]+)\/chat$/, ([id], b) => {
      const a = db.get('agents', id) ?? fail(404, 'This agent no longer exists.');
      const history = list(b.history, 'History').slice(-40).map(m => ({ role: oneOf(m.role, ['user', 'assistant'], 'Role'), content: needed(m.content, 'Message', 500_000) }));
      return engine.start({
        workflow: { name: `Chat with ${a.name}`, nodes: [{ id: 'start', type: 'start', name: 'Message', x: 80, y: 80 }, { id: 'reply', type: 'agent', name: a.name, agentId: id, prompt: '{{input}}', x: 320, y: 80 }], edges: [{ id: 'e1', from: 'start', to: 'reply' }] },
        input: needed(b.message, 'Message', 500_000), history, trigger: 'chat',
      });
    }],
    ['GET', /^runs\/([\w-]+)$/, ([id]) => ({ run: runOr404(id), events: db.events(id), files: db.all('files').filter(f => f.runId === id).map(f => view('files', f)), children: db.all('runs').filter(r => r.parentId === id).map(slim) })],
    ['POST', /^runs\/([\w-]+)\/cancel$/, ([id]) => { engine.cancel(runOr404(id).id); return {}; }],
    ['POST', /^runs\/([\w-]+)\/say$/, ([id], b) => { engine.say(runOr404(id).id, String(b.nodeId), needed(b.text, 'Message', 20_000)); return {}; }],
    ['POST', /^runs\/([\w-]+)\/retry$/, ([id], b) => again(runOr404(id), engine.retry(runOr404(id), b.from && stepIn(id, b.from)))],
    ['POST', /^runs\/([\w-]+)\/hold$/, ([id], b) => {
      engine.hold(runOr404(id).id, { ...(b.held != null && { held: Boolean(b.held) }), ...(b.stops && { stops: list(b.stops, 'Stops').map(s => stepIn(id, s)) }) });
      return {};
    }],
    ['PUT', /^runs\/([\w-]+)\/steps\/([\w-]+)$/, ([id, step], b) => again(runOr404(id), engine.amend(id, stepIn(id, step), needed(b.output, 'Result', 500_000)))],
    ['POST', /^groups$/, (_, b) => startGroup(b)],
    ['GET', /^groups\/([\w-]+)$/, ([id]) => ({ group: groupOr404(id), runs: groupOr404(id).entries.map(e => db.get('runs', e.runId)).filter(Boolean) })],
    ['POST', /^groups\/([\w-]+)\/judge$/, ([id]) => judge(id)],
    ['POST', /^groups\/([\w-]+)\/pick$/, ([id], b) => {
      const g = groupOr404(id);
      return db.put('groups', { ...g, verdict: { ...g.verdict, by: 'you', winner: oneOf(b.runId, g.entries.map(e => e.runId), 'Winner'), at: Date.now() } });
    }],
    ['POST', /^groups\/([\w-]+)\/cancel$/, ([id]) => { groupOr404(id).entries.forEach(e => engine.cancel(e.runId)); return {}; }],
    ['POST', /^groups\/([\w-]+)\/retry$/, ([id]) => {
      groupOr404(id).entries.map(e => db.get('runs', e.runId)).filter(r => ['failed', 'cancelled'].includes(r?.status)).forEach(r => again(r, engine.retry(r)));
      return groupOr404(id);
    }],
    ['DELETE', /^groups\/([\w-]+)$/, ([id]) => { groupOr404(id).entries.forEach(e => removeRun(e.runId)); db.del('groups', id); return {}; }],
    ['POST', /^agents\/([\w-]+)\/lessons$/, ([id], b) => teach(id, b.text, b.source)],
    ['DELETE', /^agents\/([\w-]+)\/lessons\/([\w-]+)$/, ([id, which]) => {
      const a = db.get('agents', id) ?? fail(404, 'This agent no longer exists.');
      return db.put('agents', { ...a, lessons: (a.lessons ?? []).filter(l => l.id !== which) });
    }],
    ['DELETE', /^runs\/([\w-]+)$/, ([id]) => { removeRun(id); return {}; }],
    ['GET', /^files\/([\w-]+)\/(.+)$/, ([run, name]) => db.get('files', `${run}/${decodeURIComponent(name)}`) ?? fail(404, 'This file no longer exists.')],
    ['POST', /^approvals\/([\w-]+)$/, ([id], b) => {
      const decision = oneOf(b.decision, ['approved', 'rejected', 'revise'], 'Decision');
      if (decision === 'revise') needed(b.comment, 'What to change', 20_000);
      const a = db.get('approvals', id);
      // Taught first, so that the agent already works by it when the step is done again.
      if (b.teach && a?.status === 'pending') {
        const run = db.get('runs', a.runId);
        teach(a.agentId ?? incoming(run.graph, a.nodeId).map(e => run.graph.nodes.find(n => n.id === e.from)).find(n => n.agentId && run.steps[n.id]?.status !== 'skipped')?.agentId, b.comment, run.name);
      }
      engine.decide(id, { decision, comment: text(b.comment, 'Comment', 20_000), ...(typeof b.content === 'string' && { content: b.content }) });
      return {};
    }],
    ['POST', /^triggers\/([\w-]+)\/fire$/, ([id], b) => fire(db.get('triggers', id) ?? fail(404, 'Not found.'), text(b.input, 'Input'))],
    ['POST', /^evals\/([\w-]+)\/run$/, ([id]) => runEval(id)],
    ['POST', /^(agents|workflows|triggers|memories|servers|evals)$/, ([c], b) => save(c, null, b)],
    ['PUT', /^(agents|workflows|triggers|memories|servers|evals)\/([\w-]+)$/, ([c, id], b) => save(c, id, b)],
    ['DELETE', /^(agents|workflows|triggers|memories|servers|evals)\/([\w-]+)$/, ([c, id]) => {
      if (c === 'workflows') db.all('versions').filter(v => v.workflowId === id).forEach(v => db.del('versions', v.id));
      db.del(c, id);
      return {};
    }],
  ];

  /** Answers one API call. Throws errors that carry a `status`. */
  async function handle(method, path, body = {}, query = {}) {
    for (const [m, re, fn] of routes) {
      const hit = m === method && re.exec(path);
      if (hit) return (await fn(hit.slice(1), body ?? {}, query)) ?? {};
    }
    fail(404, 'Not found.');
  }

  /** A call to a webhook address. With `wait`, answers when the run has ended. */
  async function hook(id, secret, payload, wait) {
    const t = db.get('triggers', id);
    if (!t || t.kind !== 'webhook' || !t.on || t.secret !== secret) fail(404, 'Not found.');
    const run = fire(t, payload);
    if (!wait) return { runId: run.id };
    const end = await engine.finished(run.id);
    return { runId: end.id, status: end.status, output: end.output, error: end.error };
  }

  let timer;
  return {
    handle, hook, check, engine,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** Connects to Claude, continues interrupted runs and starts the clock. */
    async begin() {
      await check();
      for (const e of db.all('evals')) if (e.results.some(r => !r.endedAt)) db.put('evals', { ...e, results: e.results.map(r => (r.endedAt ? r : { ...r, endedAt: Date.now(), rows: r.rows.map(x => (x.status === 'running' ? { ...x, status: 'failed', reason: 'The server stopped.' } : x)) })) });
      for (const t of db.all('triggers')) if (t.kind === 'schedule') db.put('triggers', { ...t, nextAt: nextTime(t.cron) });
      engine.resume();
      timer = setInterval(onTick, tick);
    },
    end: () => clearInterval(timer),
  };
}
