import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { createSimulated } from '../src/simulated.js';
import { priceUsage } from '../src/models.js';

const usage = priceUsage('claude-opus-5-6', { input_tokens: 1000, output_tokens: 1000 }); // $0.024
const reply = (text, extra = {}) => ({ content: [{ type: 'text', text }], stop: 'end_turn', model: 'claude-opus-5-6', usage, ...extra });
const callTool = (name, input, id = 'c1') => ({ content: [{ type: 'tool_use', id, name, input }], stop: 'tool_use', model: 'claude-opus-5-6', usage });

/** An app whose model is the given function. */
function setup(turn, db = createDb()) {
  const simulated = turn ? { simulated: true, check: async () => ({ status: 'ready' }), turn: async a => { const r = await turn(a); r.content.forEach(a.onBlock); return r; } } : createSimulated({ pace: 0 });
  const app = createApp({ db, simulated, claude: null });
  const make = (nodes, edges, extra = {}) => db.put('workflows', {
    id: 'w', name: 'Test', version: 1, ...extra,
    nodes: nodes.map(([id, type, rest]) => ({ id, type, name: id, x: 0, y: 0, ...rest })), edges: edges.map(([from, to, when], i) => ({ id: `e${i}`, from, to, ...(when && { when }) })),
  });
  const go = async (input = 'hi', id = 'w') => { const r = await app.handle('POST', `workflows/${id}/run`, { input }); return app.engine.finished(r.id); };
  const pending = async () => { for (let i = 0; i < 500; i++) { const a = db.all('approvals').find(x => x.status === 'pending'); if (a) return a; await new Promise(r => setTimeout(r, 5)); } throw new Error('No approval appeared'); };
  return { app, db, make, go, pending };
}
const A = { agentId: 'writer' };

test('parallel steps really overlap and a join sees every result', async () => {
  let busy = 0, peak = 0;
  const { make, go } = setup(async ({ messages }) => {
    peak = Math.max(peak, ++busy);
    await new Promise(r => setTimeout(r, 20));
    busy--;
    return reply(`<${messages[0].content}>`);
  });
  make([['start', 'start'], ['a', 'agent', { ...A, prompt: 'A {{input}}' }], ['b', 'agent', { ...A, prompt: 'B {{input}}' }], ['c', 'agent', { ...A, prompt: '{{a}}+{{b}}' }], ['out', 'output']],
    [['start', 'a'], ['start', 'b'], ['a', 'c'], ['b', 'c'], ['c', 'out']]);
  const run = await go('x');
  assert.equal(run.status, 'done');
  assert.equal(run.output, '<<A x>+<B x>>');
  assert.equal(peak, 2);
  assert.ok(Math.abs(run.cost - 0.072) < 1e-9);
});

test('a router runs one branch, skips the others, and the join still runs', async () => {
  const { make, go } = setup(async () => reply('ok'));
  make([['start', 'start'], ['r', 'router', { mode: 'rules', routes: [{ name: 'x', match: 'refund, charge' }, { name: 'y' }] }], ['a', 'agent', A], ['b', 'agent', A], ['out', 'output', { template: '[{{a}}|{{b}}]' }]],
    [['start', 'r'], ['r', 'a', 'x'], ['r', 'b', 'y'], ['a', 'out'], ['b', 'out']]);
  const run = await go('Please REFUND me');
  assert.equal(run.steps.b.status, 'skipped');
  assert.equal(run.output, '[ok|]');
});

test('a message reaches a working agent: with the next tool result, or as one more turn', async () => {
  const seen = [];
  let app;
  const s = setup(async ({ messages, meta }) => {
    seen.push(messages.at(-1).content);
    const run = s.db.all('runs').at(-1);
    if (meta.turn < 3) await app.handle('POST', `runs/${run.id}/say`, { nodeId: 'a', text: `note ${meta.turn}` });
    return meta.turn === 1 ? callTool('recall', { query: 'x' }) : reply(`v${meta.turn}`);
  });
  ({ app } = s);
  s.make([['start', 'start'], ['a', 'agent', { agentId: 'support' }]], [['start', 'a']]);
  const run = await s.go();
  assert.equal(run.output, 'v3');
  assert.equal(seen[1][0].type, 'tool_result');
  assert.match(seen[1][1].text, /note 1/);
  assert.match(seen[2], /note 2/);
  await assert.rejects(app.handle('POST', `runs/${run.id}/say`, { nodeId: 'a', text: 'too late' }), { status: 409 });
});

test('a message sent while the critic reads leads to another draft', async () => {
  let drafts = 0;
  const s = setup(async ({ schema }) => {
    if (!schema) return reply(`draft ${++drafts}`);
    if (drafts === 1) await s.app.handle('POST', `runs/${s.db.all('runs').at(-1).id}/say`, { nodeId: 'a', text: 'shorter' });
    return reply(JSON.stringify({ score: 9, passed: true, feedback: '' }));
  });
  s.make([['start', 'start'], ['a', 'refine', { ...A, criticId: 'critic', rounds: 1 }]], [['start', 'a']]);
  assert.equal((await s.go()).output, 'draft 2');
});

test('tools: bad input and failures go back to the model, approval gates the call', async () => {
  const seen = [];
  const { make, go, app, db, pending } = setup(async ({ messages, meta }) => {
    seen.push(messages.at(-1).content);
    if (meta.turn === 1) return callTool('http_request', { method: 'FETCH', url: 'https://a.example' });
    if (meta.turn === 2) return callTool('http_request', { method: 'GET', url: 'https://a.example' });
    return reply('done');
  });
  make([['start', 'start'], ['a', 'agent', { agentId: 'engineer' }]], [['start', 'a']]);
  const running = go();
  const ask = await pending();
  assert.equal(ask.kind, 'tool');
  assert.equal(db.get('runs', ask.runId).status, 'waiting');
  await app.handle('POST', `approvals/${ask.id}`, { decision: 'rejected', comment: 'not now' });
  const run = await running;
  assert.equal(run.status, 'done');
  assert.match(seen[1][0].content, /must be one of/);
  assert.equal(seen[2][0].is_error, true);
  assert.match(seen[2][0].content, /declined.*not now/);
  await assert.rejects(app.handle('POST', `approvals/${ask.id}`, { decision: 'approved' }), { status: 409 });
});

test('approval: revise re-runs the step before it, reject takes its own line', async () => {
  const { make, go, app, pending } = setup(async ({ messages }) => reply(/asked for these changes:\n\nshorter/.test(messages[0].content) ? 'v2' : 'v1'));
  make([['start', 'start'], ['a', 'agent', A], ['ok', 'approval'], ['yes', 'output'], ['no', 'output', { template: 'stopped' }]],
    [['start', 'a'], ['a', 'ok'], ['ok', 'yes', 'approved'], ['ok', 'no', 'rejected']]);
  let running = go();
  await app.handle('POST', `approvals/${(await pending()).id}`, { decision: 'revise', comment: 'shorter' });
  const again = await pending();
  assert.equal(again.content, 'v2');
  await app.handle('POST', `approvals/${again.id}`, { decision: 'approved' });
  assert.equal((await running).output, 'v2');
  running = go();
  await app.handle('POST', `approvals/${(await pending()).id}`, { decision: 'rejected' });
  assert.equal((await running).output, 'stopped');
});

test('refine loops until the critic passes it', async () => {
  let reviews = 0;
  const { make, go } = setup(async ({ schema, messages }) => (schema ? reply(JSON.stringify({ score: 5, passed: ++reviews === 2, feedback: 'fix it' })) : reply(messages[0].content.includes('fix it') ? 'better' : 'draft')));
  make([['start', 'start'], ['r', 'refine', { ...A, criticId: 'critic', rounds: 4 }]], [['start', 'r']]);
  const run = await go();
  assert.equal(run.output, 'better');
  assert.match(run.steps.r.note, /round 2/);
});

test('a team lead can delegate in parallel', async () => {
  const { make, go } = setup(async ({ meta, messages }) => {
    if (meta.agent.id !== 'lead') return reply(`${meta.agent.name}: ${messages[0].content}`);
    if (meta.turn === 1) return { ...callTool('delegate', { member: 'Writer', task: 't1' }, 'a'), content: [{ type: 'tool_use', id: 'a', name: 'delegate', input: { member: 'Writer', task: 't1' } }, { type: 'tool_use', id: 'b', name: 'delegate', input: { member: 'Critic', task: 't2' } }] };
    return reply(messages.at(-1).content.map(r => r.content).join(' / '));
  });
  make([['start', 'start'], ['t', 'team', { agentId: 'lead', memberIds: ['writer', 'critic'] }]], [['start', 't']]);
  assert.equal((await go()).output, 'Writer: t1 / Critic: t2');
});

test('for each runs over every item', async () => {
  const { make, go } = setup(async ({ messages }) => reply(messages[0].content.toUpperCase()));
  make([['start', 'start'], ['m', 'map', { ...A, items: '{{input}}', prompt: 'do {{item}}' }]], [['start', 'm']]);
  assert.equal((await go('- a\n2. b')).output, '## a\n\nDO A\n\n## b\n\nDO B');
});

test('the run budget stops the run before the next model call', async () => {
  let calls = 0;
  const { make, go } = setup(async () => { calls++; return callTool('recall', { query: 'x' }); });
  make([['start', 'start'], ['a', 'agent', { agentId: 'support', retries: 3 }]], [['start', 'a']], { budget: 0.05 });
  const run = await go();
  assert.equal(run.status, 'failed');
  assert.match(run.error, /budget/);
  assert.equal(calls, 3);
  assert.equal(run.steps.a.attempts, 1);
});

test('retries, then continues if the step may fail', async () => {
  let calls = 0;
  const { make, go } = setup(async () => { calls++; throw new Error('boom'); });
  make([['start', 'start'], ['a', 'agent', { ...A, retries: 1, onError: 'continue' }], ['out', 'output']], [['start', 'a'], ['a', 'out']]);
  const run = await go();
  assert.equal(calls, 2);
  assert.equal(run.status, 'done');
  assert.match(run.output, /failed: boom/);
});

test('cancel stops a run at once', async () => {
  const { make, app } = setup(({ signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted')))));
  make([['start', 'start'], ['a', 'agent', A], ['b', 'agent', A]], [['start', 'a'], ['a', 'b']]);
  const { id } = await app.handle('POST', 'workflows/w/run', { input: 'x' });
  await new Promise(r => setTimeout(r, 10));
  await app.handle('POST', `runs/${id}/cancel`);
  const run = await app.engine.finished(id);
  assert.equal(run.status, 'cancelled');
  assert.equal(run.steps.a.status, 'cancelled');
});

test('retry from a step keeps earlier results', async () => {
  const calls = [];
  const { make, go, app } = setup(async ({ meta }) => { calls.push(meta.tag.nodeId); return reply(meta.tag.nodeId + calls.length); });
  make([['start', 'start'], ['a', 'agent', A], ['b', 'agent', A]], [['start', 'a'], ['a', 'b']]);
  const first = await go();
  const { id } = await app.handle('POST', `runs/${first.id}/retry`, { from: 'b' });
  const second = await app.engine.finished(id);
  assert.deepEqual(calls, ['a', 'b', 'b']);
  assert.equal(second.steps.a.output, 'a1');
  assert.equal(second.output, 'b3');
});

test('a run cut off by a restart continues without repeating finished steps', async () => {
  const db = createDb();
  const one = setup(async ({ meta }) => (meta.tag.nodeId === 'a' ? reply('A') : new Promise(() => {})), db);
  one.make([['start', 'start'], ['a', 'agent', A], ['b', 'agent', A]], [['start', 'a'], ['a', 'b']]);
  const { id } = await one.app.handle('POST', 'workflows/w/run', { input: 'x' });
  await new Promise(r => setTimeout(r, 20));
  const disk = createDb();
  for (const c of ['settings', 'agents', 'workflows', 'runs', 'approvals']) db.all(c).forEach(d => disk.put(c, structuredClone(d)));
  const calls = [];
  const two = setup(async ({ meta, messages }) => { calls.push(meta.tag.nodeId); return reply(`B after ${messages[0].content}`); }, disk);
  await two.app.begin();
  const run = await two.app.engine.finished(id);
  two.app.end();
  assert.deepEqual(calls, ['b']);
  assert.equal(run.output, 'B after A');
});

test('a workflow step runs another workflow, within the same budget, and never itself', async () => {
  const { make, go, db, app } = setup(async () => reply('inner'));
  make([['start', 'start'], ['a', 'agent', A]], [['start', 'a']]);
  db.put('workflows', { ...db.get('workflows', 'w'), id: 'outer', name: 'Outer', nodes: [{ id: 'start', type: 'start', name: 'start' }, { id: 'f', type: 'flow', name: 'f', workflowId: 'w' }], edges: [{ id: 'e', from: 'start', to: 'f' }] });
  const run = await go('x', 'outer');
  assert.equal(run.output, 'inner');
  assert.ok(Math.abs(run.cost - 0.024) < 1e-9);
  db.put('workflows', { ...db.get('workflows', 'w'), nodes: [{ id: 'start', type: 'start', name: 'start' }, { id: 'f', type: 'flow', name: 'f', workflowId: 'outer' }], edges: [{ id: 'e', from: 'start', to: 'f' }] });
  await assert.rejects(app.handle('POST', 'workflows/outer/run', { input: 'x' }), /same workflow again/);
});

test('every sample workflow, the sample test and the planner work with the simulator', async () => {
  const { app, db, pending } = setup();
  for (const w of db.all('workflows')) {
    const { id } = await app.handle('POST', `workflows/${w.id}/run`, { input: w.sample });
    const done = app.engine.finished(id);
    if (w.id === 'brief') await app.handle('POST', `approvals/${(await pending()).id}`, { decision: 'approved' });
    const run = await done;
    assert.equal(run.status, 'done', `${w.id}: ${run.error}`);
    assert.ok(run.output.length > 40);
  }
  assert.ok(db.all('files').some(f => f.name === 'brief.md'));
  await app.handle('POST', 'evals/triage-check/run');
  while (!db.get('evals', 'triage-check').results[0].endedAt) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual(db.get('evals', 'triage-check').results[0].rows.map(r => r.status), ['passed', 'passed', 'passed']);
  const bundle = await app.handle('POST', 'plan', { goal: 'Write a weekly update for our clients.' });
  const saved = await app.handle('POST', 'import', bundle);
  const { id } = await app.handle('POST', `workflows/${saved.id}/run`, { input: 'x' });
  await app.handle('POST', `approvals/${(await pending()).id}`, { decision: 'approved' });
  assert.equal((await app.engine.finished(id)).status, 'done');
});

const LINE = [[['start', 'start'], ['a', 'agent', A], ['b', 'agent', { ...A, prompt: 'B {{a}}' }], ['out', 'output']], [['start', 'a'], ['a', 'b'], ['b', 'out']]];
const until = async test => { for (let i = 0; i < 400; i++) { const x = test(); if (x) return x; await new Promise(r => setTimeout(r, 5)); } throw new Error('It never happened'); };

test('a held run finishes the step at work, takes a changed result and goes on with it', async () => {
  const { app, db, make } = setup(async ({ messages }) => { await new Promise(r => setTimeout(r, 15)); return reply(`<${messages[0].content}>`); });
  make(...LINE);
  const { id } = await app.handle('POST', 'workflows/w/run', { input: 'x' });
  await until(() => db.get('runs', id).steps.a?.status === 'running');
  await app.handle('POST', `runs/${id}/hold`, { held: true });
  const run = await until(() => db.get('runs', id).standing?.includes('b') && db.get('runs', id));
  assert.equal(run.steps.a.output, '<x>');
  assert.equal(run.status, 'waiting');
  await app.handle('PUT', `runs/${id}/steps/a`, { output: 'better' });
  await app.handle('POST', `runs/${id}/hold`, { held: false });
  const end = await app.engine.finished(id);
  assert.equal(end.output, '<B better>');
  assert.deepEqual(end.standing, []);
  await assert.rejects(app.handle('POST', `runs/${id}/hold`, { held: true }), /already ended/);
});

test('a stop holds one step until it is lifted, survives a restart, and a run held there can be cancelled', async () => {
  const s = setup(async () => reply('ok'));
  s.make(...LINE);
  const begin = async () => {
    const { id } = await s.app.handle('POST', 'workflows/w/run', { input: 'x' });
    await s.app.handle('POST', `runs/${id}/hold`, { stops: ['b'] });
    await until(() => s.db.get('runs', id).standing?.includes('b'));
    return id;
  };
  await assert.rejects(s.app.handle('POST', `runs/${(await begin())}/hold`, { stops: ['nowhere'] }), /not part of this run/);
  const one = await begin();
  await s.app.handle('POST', `runs/${one}/cancel`);
  assert.equal((await s.app.engine.finished(one)).status, 'cancelled');

  const two = await begin();
  const next = createApp({ db: createDb({ load: () => [...['settings', 'agents', 'workflows', 'runs'].flatMap(c => s.db.all(c).map(d => [c, structuredClone(d)]))], put() {}, del() {}, addEvent() {}, events: () => [], dropEvents() {} }), simulated: createSimulated({ pace: 0 }), claude: null });
  await next.begin();
  const read = async () => (await next.handle('GET', `runs/${two}`)).run;
  for (let i = 0; i < 100 && !(await read()).standing?.length; i++) await new Promise(r => setTimeout(r, 5));
  assert.deepEqual((await read()).standing, ['b']);
  await next.handle('POST', `runs/${two}/hold`, { stops: [] });
  assert.equal((await next.engine.finished(two)).status, 'done');
  next.end();
});

test('changing a result of an ended run starts a new one that keeps the steps before it', async () => {
  let calls = 0;
  const { app, make, go } = setup(async ({ messages }) => { calls++; return reply(`<${messages[0].content}>`); });
  make(...LINE);
  const old = await go('x');
  const next = await app.handle('PUT', `runs/${old.id}/steps/a`, { output: 'mine' });
  assert.notEqual(next.id, old.id);
  const end = await app.engine.finished(next.id);
  assert.equal(end.output, '<B mine>');
  assert.equal(calls, 3);
  assert.equal(end.steps.a.edited, true);
  assert.equal(old.steps.a.output, '<x>');
  await assert.rejects(app.handle('PUT', `runs/${old.id}/steps/out`, { output: 'mine' }), /Only the result/);
});

test('a race runs each model and version on the same input, and the judge does not learn which is which', async () => {
  const used = [], asked = [];
  const { app, db, make } = setup(async ({ model, messages, schema }) => {
    if (schema) { asked.push(messages[0].content); const n = schema.properties.winner.enum; return reply(JSON.stringify({ winner: n[1], scores: n.map((entry, i) => ({ entry, reason: 'r', score: 5 + i })) })); }
    used.push(model);
    return reply(`text ${used.length}`);
  });
  make([['start', 'start'], ['a', 'agent', { ...A, prompt: 'old' }], ['ok', 'approval'], ['out', 'output']], [['start', 'a'], ['a', 'ok'], ['ok', 'out', 'approved']]);
  const w = db.get('workflows', 'w');
  await app.handle('PUT', 'workflows/w', { ...w, nodes: w.nodes.map(n => (n.id === 'a' ? { ...n, prompt: 'new' } : n)) });
  const g = await app.handle('POST', 'groups', { kind: 'race', workflowId: 'w', input: 'x', entrants: [{ version: 2 }, { version: 1 }, { model: 'claude-haiku-5-5' }] });
  const runs = await Promise.all(g.entries.map(e => app.engine.finished(e.runId)));
  assert.deepEqual(runs.map(r => r.status), ['done', 'done', 'done'], 'approvals pass by themselves');
  assert.deepEqual(runs.map(r => r.graph.nodes[1].prompt), ['new', 'old', 'new']);
  assert.deepEqual(used.sort(), ['claude-haiku-5-5', 'claude-opus-5-6', 'claude-opus-5-6']);
  const { verdict } = await app.handle('POST', `groups/${g.id}/judge`);
  assert.equal(verdict.scores.find(s => s.runId === verdict.winner).score, 6);
  assert.doesNotMatch(asked[0], /haiku|opus|version/i);
  await app.handle('POST', `groups/${g.id}/pick`, { runId: runs[0].id });
  assert.equal(db.get('groups', g.id).verdict.by, 'you');
  await assert.rejects(app.handle('POST', 'groups', { kind: 'race', workflowId: 'w', input: 'x', entrants: [{ version: 2 }] }), /two to four/);
  await assert.rejects(app.handle('POST', 'groups', { kind: 'race', workflowId: 'w', input: 'x', entrants: [{ version: 2 }, { version: 9 }] }), /no longer kept/);
});

test('a list runs once for each row, and a failed row can be run again in its place', async () => {
  let broken = true;
  const { app, db, make } = setup(async ({ messages }) => { if (broken && messages[0].content === 'two') throw new Error('Bad day'); return reply(messages[0].content.toUpperCase()); });
  make([['start', 'start'], ['a', 'agent', A], ['out', 'output']], [['start', 'a'], ['a', 'out']]);
  const g = await app.handle('POST', 'groups', { kind: 'batch', workflowId: 'w', rows: ['one', 'two'] });
  const runs = await Promise.all(g.entries.map(e => app.engine.finished(e.runId)));
  assert.deepEqual(runs.map(r => r.status), ['done', 'failed']);
  broken = false;
  await app.handle('POST', `groups/${g.id}/retry`);
  const now = db.get('groups', g.id).entries.map(e => e.runId);
  assert.equal(now[0], runs[0].id);
  assert.notEqual(now[1], runs[1].id);
  await app.engine.finished(now[1]);
  assert.deepEqual((await app.handle('GET', `groups/${g.id}`)).runs.map(r => r.output), ['ONE', 'TWO']);
  await app.handle('DELETE', `groups/${g.id}`);
  assert.equal(db.all('groups').length, 0);
  assert.equal(db.get('runs', now[0]), undefined);
});

test('a workflow can wait for another one, but two cannot start each other for ever', async () => {
  const { app, db, make, go } = setup(async ({ messages }) => { if (messages[0].content === 'break') throw new Error('Broken'); return reply(`<${messages[0].content}>`); });
  make([['start', 'start'], ['a', 'agent', A], ['out', 'output']], [['start', 'a'], ['a', 'out']]);
  db.put('workflows', { ...db.get('workflows', 'w'), id: 'v', name: 'Second' });
  const after = f => ({ name: 'Then', kind: 'after', afterId: 'w', when: 'done', workflowId: 'v', input: 'from {{input}}', on: true, ...f });
  const t = await app.handle('POST', 'triggers', after());
  await assert.rejects(app.handle('POST', 'triggers', after({ workflowId: 'w' })), /without end/);
  await assert.rejects(app.handle('POST', 'triggers', after({ afterId: 'v', workflowId: 'w' })), /without end/);
  await go('x');
  const second = await until(() => db.all('runs').find(r => r.workflowId === 'v' && r.endedAt));
  assert.equal(second.output, '<from <x>>');
  assert.equal(second.trigger, 'after');
  await go('break');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(db.all('runs').filter(r => r.workflowId === 'v').length, 1, 'only set to follow runs that arrive');
  await app.handle('PUT', `triggers/${t.id}`, after({ when: 'failed', input: '' }));
  await go('break');
  assert.match((await until(() => db.all('runs').find(r => r.workflowId === 'v' && r.endedAt && r !== second && r.id !== second.id))).input, /Test failed: Broken/);
});

test('the result goes to the address of the workflow, and a bad answer is noted on the run', async () => {
  const sent = [];
  const db = createDb();
  const claude = { check: async () => ({ status: 'ready' }), turn: async a => { const r = reply('Result'); r.content.forEach(a.onBlock); return r; } };
  const app = createApp({ db, claude, simulated: createSimulated({ pace: 0 }), http: async r => { sent.push(r); return sent.length > 1 ? 'HTTP 500\n\nno' : 'HTTP 200\n\nok'; } });
  await app.handle('POST', 'provider/check');
  const w = await app.handle('POST', 'workflows', { name: 'Send', notify: 'https://example.com/hook', nodes: [{ id: 'start', type: 'start', name: 'In' }, { id: 'a', type: 'agent', name: 'A', agentId: 'writer' }], edges: [{ id: 'e', from: 'start', to: 'a' }] });
  await assert.rejects(app.handle('PUT', `workflows/${w.id}`, { ...w, notify: 'file:///etc/passwd' }), /address must start/);
  const one = await app.handle('POST', `workflows/${w.id}/run`, { input: 'x' });
  assert.equal((await until(() => db.get('runs', one.id).sent)).ok, true);
  assert.equal(sent[0].url, 'https://example.com/hook');
  assert.equal(JSON.parse(sent[0].body).text, 'Send\n\nResult');
  const two = await app.handle('POST', `workflows/${w.id}/run`, { input: 'x' });
  assert.deepEqual((({ ok, answer }) => [ok, answer])(await until(() => db.get('runs', two.id).sent)), [false, 'HTTP 500']);
  assert.equal((await app.handle('GET', `workflows/${w.id}/export`)).workflow.notify, undefined, 'the address can hold a secret');
});

test('an agent remembers what it was taught, also from work that was sent back', async () => {
  const systems = [];
  const { app, db, make, pending } = setup(async ({ system }) => { systems.push(system); return reply('draft'); });
  make([['start', 'start'], ['a', 'agent', A], ['ok', 'approval'], ['out', 'output']], [['start', 'a'], ['a', 'ok'], ['ok', 'out', 'approved']]);
  await app.handle('POST', 'agents/writer/lessons', { text: 'Dates as 5 March' });
  const { id } = await app.handle('POST', 'workflows/w/run', { input: 'x' });
  const first = await pending();
  await app.handle('POST', `approvals/${first.id}`, { decision: 'revise', comment: 'Shorter', teach: true });
  await app.handle('POST', `approvals/${(await until(() => db.all('approvals').find(a => a.status === 'pending' && a.id !== first.id))).id}`, { decision: 'approved' });
  await app.engine.finished(id);
  assert.match(systems[0], /- Dates as 5 March/);
  assert.doesNotMatch(systems[0], /Shorter/);
  assert.match(systems[1], /- Shorter/);
  // Saving the form of the agent, opened before the lesson, does not lose it.
  const { lessons, ...form } = db.get('agents', 'writer');
  await app.handle('PUT', 'agents/writer', { ...form, about: 'New' });
  assert.deepEqual(db.get('agents', 'writer').lessons.map(l => l.text), ['Dates as 5 March', 'Shorter']);
  await app.handle('DELETE', `agents/writer/lessons/${lessons[0].id}`);
  assert.deepEqual(db.get('agents', 'writer').lessons.map(l => l.text), ['Shorter']);
});
