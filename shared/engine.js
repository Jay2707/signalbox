import { runAgent } from './agent.js';
import { searchMemories } from './tools.js';
import { asText, downstream, incoming, outgoing, render, stepAgents, toItems, validate } from './graph.js';

export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
const MAX_ITEMS = 100;
const ACTIVE = ['queued', 'running', 'waiting'];
/** Steps with one agent to talk to. The others run several at once or answer in a fixed form. */
export const HEARS = ['agent', 'team', 'refine'];
export const isActive = run => ACTIVE.includes(run.status);

const fatal = message => Object.assign(new Error(message), { fatal: true });
const wait = (ms, signal) => new Promise((ok, no) => {
  const t = setTimeout(ok, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true });
});

/** Lets `size()` callers through at a time; the limit can change while running. */
function gate(size) {
  let busy = 0;
  const queue = [];
  const next = () => { while (queue.length && busy < size()) { busy++; queue.shift()(); } };
  return async fn => {
    await new Promise(ok => { queue.push(ok); next(); });
    try { return await fn(); } finally { busy--; next(); }
  };
}

const VERDICT = {
  type: 'object',
  properties: {
    score: { type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
    passed: { type: 'boolean', description: 'True only if every criterion is met' },
    feedback: { type: 'string', description: 'What to change, most important first. Empty if it passed.' },
  },
  required: ['score', 'passed', 'feedback'],
  additionalProperties: false,
};

/**
 * Runs workflow graphs. `emit` receives everything the UI needs live; `provider()` returns the model provider in use.
 */
export function createEngine({ db, provider, emit, http, env = {}, onEnd = () => {} }) {
  const live = new Map(); // runId -> { abort, done }
  const answers = new Map(); // approvalId -> resolve
  const settings = () => db.get('settings', 'main');
  const slot = gate(() => settings().parallel);

  const spentToday = () => {
    const day = new Date().setHours(0, 0, 0, 0);
    return db.all('runs').reduce((s, r) => s + (!r.parentId && !r.simulated && r.startedAt >= day ? r.cost : 0), 0);
  };

  const blank = (name, trigger, input) => ({
    id: uid(), workflowId: null, name, status: 'queued', trigger, input, graph: { nodes: [], edges: [] }, cast: {}, steps: {},
    cost: 0, usage: { in: 0, out: 0, read: 0, write: 0 }, budget: settings().runBudget || null,
    simulated: provider().simulated === true, startedAt: Date.now(), endedAt: null, output: null, error: null,
  });

  /** One structured question to a model, outside any workflow. Logged and budgeted like a run. */
  async function ask({ name, trigger, agent, prompt, schema }) {
    const run = { ...blank(name, trigger, prompt), status: 'running', steps: { ask: { status: 'running', startedAt: Date.now() } } };
    const abort = new AbortController();
    const ctx = context(run, abort, () => db.put('runs', run));
    ctx.save();
    live.set(run.id, { abort, done: Promise.resolve(run) });
    try {
      const { data } = await runAgent(ctx, { agent: { id: null, model: settings().model, effort: 'medium', maxTurns: 2, ...agent }, prompt, schema, tag: { nodeId: 'ask' } });
      run.status = 'done';
      run.output = JSON.stringify(data, null, 2);
      return data;
    } catch (e) {
      run.status = abort.signal.aborted ? 'cancelled' : 'failed';
      run.error = e.message ?? String(e);
      throw new Error(run.error);
    } finally {
      live.delete(run.id);
      run.endedAt = run.steps.ask.endedAt = Date.now();
      run.steps.ask.status = run.status;
      ctx.save();
    }
  }

  /** Creates a run and starts it in the background. */
  function start({ workflow, input, trigger = 'manual', parent, budget, steps = {}, retryOf, history, unattended, ...extra }) {
    const agents = Object.fromEntries(db.all('agents').map(a => [a.id, a]));
    const workflows = Object.fromEntries(db.all('workflows').map(w => [w.id, w]));
    const problems = validate(workflow, { agents, workflows, selfId: workflow.id });
    if (problems.length) throw Object.assign(new Error(problems[0].message), { status: 422, problems });
    const cast = {};
    for (const id of workflow.nodes.flatMap(stepAgents)) cast[id] = { name: agents[id].name, letter: agents[id].letter, color: agents[id].color };
    const run = {
      ...blank(workflow.name, trigger, input), workflowId: workflow.id ?? null, cast, steps,
      graph: structuredClone({ nodes: workflow.nodes, edges: workflow.edges }),
      budget: budget ?? (workflow.budget || settings().runBudget || null),
      ...(parent && { parentId: parent.id, rootId: parent.rootId ?? parent.id }), ...(retryOf && { retryOf }), ...(history && { history }),
      ...(unattended && { unattended }), ...(workflow.model && { model: workflow.model }), ...extra,
    };
    db.put('runs', run);
    launch(run);
    return run;
  }

  function launch(run) {
    const abort = new AbortController();
    const ctx = context(run, abort, () => db.put('runs', run));
    const done = execute(ctx, abort).finally(() => live.delete(run.id));
    done.then(onEnd).catch(e => console.error(e));
    live.set(run.id, { abort, done, ctx });
  }

  async function execute(ctx, abort) {
    const { run, save } = ctx;
    const nodes = Object.fromEntries(run.graph.nodes.map(n => [n.id, n]));
    const memo = {};
    let rejected = false;

    // A step settles once every line into it has. It runs if at least one of them carried work.
    const settle = id => (memo[id] ??= (async () => {
      const node = nodes[id];
      const lines = incoming(run.graph, id);
      const before = await Promise.all(lines.map(e => settle(e.from)));
      const liveLines = lines.filter((e, i) => before[i].status !== 'skipped' && (!e.when || e.when === before[i].route));
      const kept = run.steps[id];
      if (kept && ['done', 'skipped'].includes(kept.status)) { if (kept.route === 'rejected') rejected = true; return kept; }
      if (lines.length && !liveLines.length) {
        run.steps[id] = { status: 'skipped' };
        save();
        return run.steps[id];
      }
      const sources = [...new Set(liveLines.map(e => e.from))].map(s => nodes[s]);
      await clear(ctx, id);
      const step = await runStep(ctx, node, sources);
      if (step.route === 'rejected') rejected = true;
      return step;
    })());

    run.status = 'running';
    run.standing = [];
    save();
    try {
      await Promise.all(run.graph.nodes.map(n => settle(n.id)));
      const ends = run.graph.nodes.filter(n => n.type === 'output');
      const last = (ends.length ? ends : run.graph.nodes.filter(n => !outgoing(run.graph, n.id).length)).map(n => run.steps[n.id]).filter(s => s.status !== 'skipped');
      run.output = last.map(s => asText(s.output)).join('\n\n') || null;
      run.status = rejected && !last.length ? 'rejected' : 'done';
    } catch (e) {
      const stopped = abort.signal.aborted && abort.signal.reason === 'cancelled';
      abort.abort('failed');
      await Promise.allSettled(Object.values(memo));
      run.status = stopped ? 'cancelled' : 'failed';
      run.error = stopped ? null : e.message;
    }
    for (const [id, s] of Object.entries(run.steps)) if (['running', 'waiting', 'queued'].includes(s.status)) Object.assign(run.steps[id], { status: 'cancelled', endedAt: Date.now() });
    for (const a of db.all('approvals')) if (a.runId === run.id && a.status === 'pending') db.put('approvals', { ...a, status: 'expired', decidedAt: Date.now() });
    run.endedAt = Date.now();
    run.standing = [];
    save();
    return run;
  }

  /** Keeps a step from starting while a person holds the run, or has put a stop before the step. */
  async function clear(ctx, id) {
    const { run } = ctx;
    while (run.held || run.stops?.includes(id)) {
      ctx.signal.throwIfAborted();
      if (!run.standing.includes(id)) { run.standing = [...run.standing, id]; ctx.review(); }
      await new Promise((ok, no) => { ctx.standing.add(ok); ctx.signal.addEventListener('abort', () => no(ctx.signal.reason), { once: true }); });
    }
    if (run.standing.includes(id)) { run.standing = run.standing.filter(x => x !== id); ctx.review(); }
  }

  /** Everything a step or an agent may touch while it runs. */
  function context(run, abort, save) {
    const root = run.rootId ?? run.id;
    const files = {
      list: () => db.all('files').filter(f => f.runId === root).map(f => f.name),
      read: name => db.get('files', `${root}/${name}`)?.content,
      save: (name, content) => db.put('files', { id: `${root}/${name}`, runId: root, name, content, at: Date.now() }),
    };
    const memory = {
      search: (q, n) => searchMemories(db.all('memories'), q, n),
      save: (title, text) => {
        const same = db.all('memories').find(m => m.title.toLowerCase() === title.toLowerCase());
        db.put('memories', { ...(same ?? { id: uid(), tags: [] }), title, text, source: run.name, at: Date.now() });
      },
    };
    // Live text is grouped so that a fast model does not flood the browser.
    const pending = new Map();
    const flush = () => { for (const d of pending.values()) emit({ type: 'delta', runId: run.id, ...d }); pending.clear(); };
    const inbox = {}; // nodeId -> messages not yet passed on
    const ctx = {
      run, save, signal: abort.signal, toolbox: { files, memory, http }, standing: new Set(),
      log: event => { flush(); const e = { ...event, at: Date.now() }; db.addEvent(run.id, e); emit({ type: 'event', runId: run.id, event: e }); },
      delta: d => {
        const key = `${d.nodeId}|${d.lane ?? ''}|${d.kind}`;
        const had = pending.get(key);
        if (had) had.text += d.text; else pending.set(key, { ...d });
        if (pending.size === 1 && !had) setTimeout(flush, 60);
      },
      say: (nodeId, text) => { (inbox[nodeId] ??= []).push(text); ctx.log({ nodeId, type: 'said', text }); },
      said: nodeId => inbox[nodeId]?.splice(0) ?? [],
      servers: ids => (ids ?? []).map(id => db.get('servers', id)).filter(Boolean).map(s => ({ name: s.name, url: s.url, token: s.tokenEnv && env[s.tokenEnv] })),
      source: (nodeId, list) => {
        const s = run.steps[nodeId];
        s.sources = [...(s.sources ?? []), ...list].filter((x, i, a) => a.findIndex(y => y.url === x.url) === i);
      },
      model: args => slot(async () => {
        ctx.signal.throwIfAborted();
        if ((provider().simulated === true) !== run.simulated) throw fatal('Switched between simulated and live models while this run was open. Start it again.');
        if (run.budget && run.cost >= run.budget) throw fatal(`Stopped at the run budget of $${run.budget}.`);
        const { dailyBudget } = settings();
        if (dailyBudget && !run.simulated && spentToday() >= dailyBudget) throw fatal(`Stopped at the daily budget of $${dailyBudget}.`);
        const reply = await provider().turn({ ...args, signal: ctx.signal });
        ctx.charge(args.meta.tag.nodeId, reply.usage);
        return reply;
      }),
      charge: (nodeId, u) => {
        for (const t of [run, (run.steps[nodeId] ??= {})]) {
          t.cost = (t.cost ?? 0) + u.cost;
          t.usage ??= { in: 0, out: 0, read: 0, write: 0 };
          for (const k of ['in', 'out', 'read', 'write']) t.usage[k] += u[k];
        }
        save();
      },
      approve: async request => {
        if (run.unattended) return request.kind === 'gate' ? { decision: 'approved', comment: 'Approved automatically: nobody is asked in a test or a race' } : { decision: 'rejected', comment: 'Tools that need approval are off in tests and races.' };
        const doc = { id: uid(), runId: run.id, runName: run.name, status: 'pending', at: Date.now(), ...request };
        const step = run.steps[request.nodeId];
        const answer = new Promise((ok, no) => {
          answers.set(doc.id, ok);
          ctx.signal.addEventListener('abort', () => no(ctx.signal.reason), { once: true });
        });
        step.waits = (step.waits ?? 0) + 1;
        mark(step, 'waiting');
        db.put('approvals', doc);
        try { return await answer; } finally {
          answers.delete(doc.id);
          if (--step.waits === 0) mark(step, 'running');
        }
      },
    };
    ctx.review = () => {
      const all = Object.values(run.steps).map(s => s.status);
      if (isActive(run)) run.status = !all.includes('running') && (all.includes('waiting') || run.standing?.length) ? 'waiting' : 'running';
      save();
    };
    const mark = (step, status) => { step.status = status; ctx.review(); };
    ctx.mark = mark;
    return ctx;
  }

  async function runStep(ctx, node, sources) {
    const { run } = ctx;
    const step = (run.steps[node.id] = { status: 'running', startedAt: Date.now(), attempts: 0, cost: 0 });
    ctx.mark(step, 'running');
    const tries = 1 + (node.retries ?? 0);
    for (;;) {
      step.attempts++;
      try {
        const out = await perform(ctx, node, sources);
        Object.assign(step, { output: out.output, route: out.route, note: out.note, error: null, endedAt: Date.now() });
        ctx.mark(step, 'done');
        return step;
      } catch (e) {
        if (ctx.signal.aborted) throw e;
        step.error = e.message ?? String(e);
        if (!e.fatal && step.attempts < tries) {
          ctx.log({ nodeId: node.id, type: 'note', text: `Attempt ${step.attempts} failed: ${step.error} Trying again.` });
          await wait(1000 * 2 ** (step.attempts - 1), ctx.signal);
          continue;
        }
        step.endedAt = Date.now();
        ctx.mark(step, 'failed');
        if (e.fatal || node.onError !== 'continue') throw e;
        step.output = `[“${node.name}” failed: ${step.error}]`;
        return step;
      }
    }
  }

  /** Carries out one step and returns { output, route?, note? }. */
  async function perform(ctx, node, sources, revision) {
    const { run } = ctx;
    const scope = { input: run.input };
    for (const n of run.graph.nodes) if (run.steps[n.id]?.output != null && n.type !== 'start') scope[n.name.trim().toLowerCase()] = run.steps[n.id].output;
    const handed = sources.length === 1
      ? asText(run.steps[sources[0].id].output)
      : sources.map(s => `## ${s.name}\n\n${asText(run.steps[s.id].output)}`).join('\n\n');
    const fill = (template, extra) => (template?.trim() ? render(template, { ...scope, ...extra }) : handed);
    const agent = id => { const a = db.get('agents', id); if (!a) throw fatal('An agent used by this step was deleted.'); return run.model ? { ...a, model: run.model } : a; };
    const base = () => fill(node.prompt) + (revision ? `\n\n---\nYour previous version:\n\n${asText(revision.previous)}\n\nA reviewer asked for these changes:\n\n${revision.comment}` : '');
    const tag = { nodeId: node.id };

    switch (node.type) {
      case 'start': return { output: run.input };
      case 'output': return { output: fill(node.template) };

      case 'agent': return { output: (await runAgent(ctx, { agent: agent(node.agentId), prompt: base(), history: run.history, tag })).text };

      case 'team': {
        const lead = agent(node.agentId);
        const members = node.memberIds.map(agent);
        let n = 0;
        const delegate = {
          name: 'delegate', label: 'Delegate',
          description: 'Give a task to a team member and get their finished work back. Members see only what you write here, so include all the context they need. Call it several times at once to have members work in parallel.',
          input_schema: {
            type: 'object',
            properties: { member: { type: 'string', enum: members.map(m => m.name) }, task: { type: 'string', description: 'A complete, self-contained task' } },
            required: ['member', 'task'], additionalProperties: false,
          },
          run: async ({ member, task }) => {
            const m = members.find(x => x.name === member);
            return (await runAgent(ctx, { agent: m, prompt: task, deaf: true, tag: { ...tag, lane: `${m.name} ${++n}` } })).text;
          },
        };
        const roster = `You lead a team. Members:\n${members.map(m => `- ${m.name}: ${m.about || 'no description'}`).join('\n')}\n\nDelegate the parts a member is better placed to do, and check what comes back. Do the rest yourself.`;
        return { output: (await runAgent(ctx, { agent: lead, prompt: base(), extraTools: [delegate], extraSystem: roster, tag })).text };
      }

      case 'refine': {
        const writer = agent(node.agentId), critic = agent(node.criticId);
        const task = base();
        let rounds = node.rounds || 3;
        let draft, review;
        for (let i = 1; i <= rounds; i++) {
          const prompt = i === 1 ? task : `${task}\n\n---\nYour previous draft:\n\n${draft}\n\nWhat the critic asked you to change:\n\n${review.feedback}`;
          draft = (await runAgent(ctx, { agent: writer, prompt, tag: { ...tag, lane: `Draft ${i}` } })).text;
          review = (await runAgent(ctx, {
            agent: critic, schema: VERDICT, tag: { ...tag, lane: `Review ${i}` },
            prompt: `Judge this draft against the criteria.\n\n# Criteria\n${node.criteria || 'It fully does what the task asks, is correct, and is clear.'}\n\n# Task\n${task}\n\n# Draft\n${draft}`,
          })).data;
          // What a person wrote while the critic was reading counts as feedback, and earns one more round if needed.
          const said = ctx.said(node.id);
          if (said.length) { review.feedback = [review.feedback, ...said].filter(Boolean).join('\n\n'); rounds = Math.max(rounds, i + 1); }
          else if (review.passed) return { output: draft, note: `Passed in round ${i} with ${review.score}/10` };
        }
        return { output: draft, note: `Best effort after ${rounds} rounds, last score ${review.score}/10` };
      }

      case 'map': {
        const items = toItems(fill(node.items));
        if (!items.length) return { output: '', note: 'The list was empty' };
        if (items.length > MAX_ITEMS) throw fatal(`The list has ${items.length} items. The limit is ${MAX_ITEMS}.`);
        const a = agent(node.agentId);
        const parts = await Promise.all(items.map(async (item, i) => {
          const name = asText(item).split('\n')[0].slice(0, 60);
          const { text } = await runAgent(ctx, { agent: a, prompt: node.prompt?.trim() ? render(node.prompt, { ...scope, item }) : asText(item), tag: { ...tag, lane: `${i + 1}. ${name}` } });
          return `## ${name}\n\n${text}`;
        }));
        return { output: parts.join('\n\n'), note: `${items.length} items` };
      }

      case 'router': {
        if (node.mode === 'rules') {
          const text = handed.toLowerCase();
          const hit = node.routes.find(r => r.match && r.match.split(',').some(w => w.trim() && text.includes(w.trim().toLowerCase()))) ?? node.routes.find(r => !r.match);
          return { output: handed, route: hit.name, note: `Took “${hit.name}”` };
        }
        const { data } = await runAgent(ctx, {
          agent: { id: null, name: 'Router', model: run.model || node.model || settings().model, effort: 'low', system: 'You route work to the right place.', maxTurns: 2 },
          prompt: `${node.prompt?.trim() ? fill(node.prompt) : 'Pick the best route for this.'}\n\n# Routes\n${node.routes.map(r => `- ${r.name}${r.about ? `: ${r.about}` : ''}`).join('\n')}\n\n# Work\n${handed}`,
          schema: {
            type: 'object',
            properties: { reason: { type: 'string', description: 'One sentence' }, route: { type: 'string', enum: node.routes.map(r => r.name) } },
            required: ['reason', 'route'], additionalProperties: false,
          },
          tag,
        });
        return { output: handed, route: data.route, note: data.reason };
      }

      case 'approval': {
        const redo = sources.length === 1 && ['agent', 'team', 'refine'].includes(sources[0].type) ? sources[0] : null;
        let content = handed;
        for (;;) {
          const a = await ctx.approve({ kind: 'gate', nodeId: node.id, title: node.name, message: node.message ? render(node.message, scope) : '', content, canRevise: Boolean(redo) });
          if (a.decision === 'revise' && redo) {
            ctx.log({ nodeId: node.id, type: 'note', text: `Sent back to ${redo.name}: ${a.comment}` });
            const before = incoming(run.graph, redo.id).map(e => run.graph.nodes.find(n => n.id === e.from)).filter(n => run.steps[n.id].status !== 'skipped');
            const step = run.steps[redo.id];
            ctx.mark(step, 'running');
            const next = await perform(ctx, redo, before, { previous: content, comment: a.comment });
            Object.assign(step, { output: next.output, note: 'Revised after review' });
            ctx.mark(step, 'done');
            content = next.output;
            continue;
          }
          ctx.log({ nodeId: node.id, type: 'note', text: `${a.decision === 'approved' ? 'Approved' : 'Rejected'}${a.comment ? `: ${a.comment}` : ''}` });
          return { output: a.content ?? content, route: a.decision, note: a.comment };
        }
      }

      case 'flow': {
        const workflow = db.get('workflows', node.workflowId);
        const child = start({
          workflow, input: fill(node.input), trigger: 'workflow', parent: run, unattended: run.unattended, ...(run.model && { model: run.model }),
          budget: run.budget ? Math.max(run.budget - run.cost, 0.000001) : undefined,
        });
        run.steps[node.id].childId = child.id;
        const stop = () => cancel(child.id);
        ctx.signal.addEventListener('abort', stop, { once: true });
        const end = await live.get(child.id).done;
        ctx.signal.removeEventListener('abort', stop);
        ctx.charge(node.id, { ...end.usage, cost: end.cost });
        if (end.status !== 'done') throw new Error(end.error ?? `“${workflow.name}” was ${end.status}.`);
        return { output: end.output };
      }
    }
  }

  /** Passes a person's message to a step that is working. Its agent reads it at its next turn. */
  function say(id, nodeId, text) {
    const run = db.get('runs', id), node = run?.graph.nodes.find(n => n.id === nodeId), ctx = live.get(id)?.ctx;
    if (!ctx || run.steps[nodeId]?.status !== 'running' || !HEARS.includes(node?.type)) throw Object.assign(new Error('This step is not listening. Only an agent that is working can take a message.'), { status: 409 });
    ctx.say(nodeId, text);
  }

  function cancel(id) {
    live.get(id)?.abort.abort('cancelled');
  }

  /** Holds a run, lets it go on, or sets the steps before which it stops. Steps at work always finish. */
  function hold(id, { held, stops }) {
    const ctx = live.get(id)?.ctx;
    if (!ctx) throw Object.assign(new Error('This run has already ended.'), { status: 409 });
    if (held != null) ctx.run.held = held;
    if (stops) ctx.run.stops = stops;
    ctx.save();
    ctx.standing.forEach(ok => ok());
    ctx.standing.clear();
  }

  /** Replaces what a step produced. A run under way goes on with it; one that has ended is run again from there. */
  function amend(id, nodeId, output) {
    const ctx = live.get(id)?.ctx, run = ctx?.run ?? db.get('runs', id), step = run.steps[nodeId], change = { output, note: 'Changed by you', edited: true };
    if (step?.status !== 'done' || ['start', 'output'].includes(run.graph.nodes.find(n => n.id === nodeId).type)) throw Object.assign(new Error('Only the result of a finished step can be changed.'), { status: 409 });
    if (!ctx) return retry(run, null, { [nodeId]: change });
    if ([...downstream(run.graph, nodeId)].some(n => run.steps[n])) throw Object.assign(new Error('A later step already works with this. Hold the run before that step, or change it once the run has ended.'), { status: 409 });
    Object.assign(step, change);
    ctx.log({ nodeId, type: 'note', text: 'A person changed this result.' });
    ctx.save();
    return run;
  }

  /** Starts a new run that keeps the results of every step not after `from`. Without `from`, continues at what failed or was changed. */
  function retry(old, from, changes = {}) {
    const redo = new Set([...(from ? [from, ...downstream(old.graph, from)] : []), ...Object.keys(changes).flatMap(c => [...downstream(old.graph, c)])]);
    const steps = {};
    for (const [id, s] of Object.entries(old.steps)) if (!redo.has(id) && ['done', 'skipped'].includes(s.status)) steps[id] = { ...s, cost: 0, usage: undefined, reused: true, ...changes[id] };
    return start({ workflow: { id: old.workflowId, name: old.name, budget: old.budget, ...old.graph }, input: old.input, trigger: 'retry', steps, retryOf: old.id, history: old.history, ...(old.model && { model: old.model }) });
  }

  function decide(id, { decision, comment, content }) {
    const doc = db.get('approvals', id);
    if (!doc || doc.status !== 'pending' || !answers.has(id)) throw Object.assign(new Error('This request is no longer open.'), { status: 409 });
    db.put('approvals', { ...doc, status: decision, comment, decidedAt: Date.now() });
    answers.get(id)({ decision, comment, content });
  }

  /** Picks up runs that were cut off when the server stopped. Finished steps are kept. */
  function resume() {
    for (const a of db.all('approvals')) if (a.status === 'pending') db.put('approvals', { ...a, status: 'expired', decidedAt: Date.now() });
    for (const run of db.all('runs').filter(isActive)) {
      // Child runs are started again by their parent; one-off questions have nobody left to answer.
      if (run.parentId || !run.graph.nodes.length) { db.put('runs', { ...run, status: 'cancelled', endedAt: Date.now() }); continue; }
      launch(run);
    }
  }

  const finished = id => live.get(id)?.done ?? Promise.resolve(db.get('runs', id));
  return { start, ask, say, cancel, hold, amend, retry, decide, resume, finished, spentToday };
}
