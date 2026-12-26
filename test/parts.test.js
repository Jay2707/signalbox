import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { nextTime, parseCron } from '../src/cron.js';
import { render, toItems, validate } from '../src/graph.js';
import { httpRequest, isPrivate } from '../src/http.js';
import { priceUsage } from '../src/models.js';
import { searchMemories } from '../src/tools.js';
import { createDb } from '../src/db.js';
import { openDisk } from '../src/sqlite.js';
import { createApp } from '../src/app.js';
import { createSimulated } from '../src/simulated.js';

test('cron finds the next local time', () => {
  const from = new Date(2026, 0, 30, 10, 15).getTime(); // a Friday
  const at = e => { const d = new Date(nextTime(e, from)); return [d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]; };
  assert.deepEqual(at('*/20 * * * *'), [1, 30, 10, 20]);
  assert.deepEqual(at('0 9 * * 1-5'), [2, 2, 9, 0]);
  assert.deepEqual(at('0 9 1 * *'), [2, 1, 9, 0]);
  assert.deepEqual(at('0 0 13 * 0'), [2, 1, 0, 0]);
  assert.equal(nextTime('0 0 31 2 *', from), null);
  for (const bad of ['* * * *', '60 * * * *', '5-1 * * * *', '*/0 * * * *', 'a * * * *']) assert.throws(() => parseCron(bad));
});

test('templates fill names and JSON fields, and lists parse', () => {
  assert.equal(render('{{ Input }} {{input.a.b}} {{My step}} {{gone}}', { input: '{"a":{"b":2}}', 'my step': 'ok' }), '{"a":{"b":2}} 2 ok ');
  assert.deepEqual(toItems('```json\n["a","b"]\n```'), ['a', 'b']);
  assert.deepEqual(toItems('1. a\n- b\n\nc'), ['a', 'b', 'c']);
});

test('validation finds loops, missing agents and unknown references', () => {
  const n = (id, type, rest) => ({ id, type, name: id, ...rest });
  const g = { nodes: [n('s', 'start'), n('a', 'agent', { prompt: '{{later}}' }), n('b', 'agent')], edges: [{ from: 's', to: 'a' }, { from: 'a', to: 'b' }, { from: 'b', to: 'a' }] };
  const text = validate(g).map(p => p.message).join('\n');
  assert.match(text, /part of a loop/);
  assert.match(text, /Choose an agent/);
  assert.match(text, /\{\{later\}\}/);
});

test('the HTTP tool refuses private addresses, also behind a name', async () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.0.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) assert.ok(isPrivate(a), a);
  for (const a of ['8.8.8.8', '2606:4700::1111']) assert.ok(!isPrivate(a), a);
  await assert.rejects(async () => httpRequest({ method: 'GET', url: 'http://127.0.0.1:1/' }), /Private/);
  await assert.rejects(async () => httpRequest({ method: 'GET', url: 'http://[::1]/' }), /Private/);
  await assert.rejects(async () => httpRequest({ method: 'GET', url: 'http://localhost:1/' }), /Private/);
  await assert.rejects(async () => httpRequest({ method: 'GET', url: 'file:///etc/passwd' }), /Only http/);
});

test('prices include cache rates and the long-prompt rate of Haiku', () => {
  assert.equal(priceUsage('claude-opus-5-6', { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6 }).cost, 4 + 20 + 0.2 + 5);
  assert.ok(Math.abs(priceUsage('claude-haiku-5-5', { input_tokens: 50_000 }).cost - 0.005) < 1e-12);
  assert.ok(Math.abs(priceUsage('claude-haiku-5-5', { input_tokens: 200_000 }).cost - 0.1) < 1e-12);
});

test('memory search ranks title matches first', () => {
  const all = [{ title: 'Voice', text: 'mentions refund once' }, { title: 'Refund policy', text: 'x' }, { title: 'Other', text: 'y' }];
  assert.deepEqual(searchMemories(all, 'refunds refund').map(m => m.title), ['Refund policy', 'Voice']);
});

test('SQLite keeps documents and events', () => {
  const dir = mkdtempSync(join(tmpdir(), 'signalbox-'));
  try {
    const disk = openDisk(join(dir, 'a.db'));
    const db = createDb(disk);
    db.put('runs', { id: 'r', n: 1 }); db.put('runs', { id: 'r', n: 2 }); db.addEvent('r', { a: 1 }); db.addEvent('r', { a: 2 });
    disk.close();
    const disk2 = openDisk(join(dir, 'a.db'));
    const again = createDb(disk2);
    assert.deepEqual([again.get('runs', 'r'), again.events('r')], [{ id: 'r', n: 2 }, [{ a: 1 }, { a: 2 }]]);
    again.del('runs', 'r');
    assert.deepEqual(again.events('r'), []);
    disk2.close();
  } finally { rmSync(dir, { recursive: true }); }
});

test('the API rejects bad documents, versions workflows and fires triggers', async () => {
  const db = createDb();
  const app = createApp({ db, simulated: createSimulated({ pace: 0 }), claude: null });
  const put = (p, b) => app.handle('PUT', p, b);
  await assert.rejects(put('agents/writer', { ...db.get('agents', 'writer'), model: 'gpt' }), { status: 422 });
  await assert.rejects(put('agents/writer', { ...db.get('agents', 'writer'), name: 'Critic' }), /already is/);
  await assert.rejects(app.handle('POST', 'servers', { name: 'x', url: 'https://a.example', tokenEnv: 'ANTHROPIC_API_KEY' }), /MCP_/);
  await assert.rejects(app.handle('POST', 'triggers', { name: 'x', kind: 'schedule', cron: '61 * * * *', workflowId: 'brief' }), /valid minute/);

  const w = db.get('workflows', 'launch');
  await put('workflows/launch', { ...w, nodes: w.nodes.map(n => ({ ...n, x: n.x + 20 })) });
  assert.equal(db.get('workflows', 'launch').version, 1);
  await put('workflows/launch', { ...w, name: 'New name' });
  assert.equal(db.get('workflows', 'launch').version, 2);
  assert.equal((await app.handle('GET', 'workflows/launch/versions'))[0].doc.name, w.name);

  const t = await app.handle('POST', 'triggers', { name: 'Hook', kind: 'webhook', workflowId: 'launch', input: 'Feature: {{input.title}}', on: true });
  await assert.rejects(app.hook(t.id, 'wrong', '{}'), { status: 404 });
  const res = await app.hook(t.id, t.secret, '{"title":"Dark mode"}', true);
  assert.equal(res.status, 'done');
  assert.equal(db.get('runs', res.runId).input, 'Feature: Dark mode');
  await app.handle('DELETE', `runs/${res.runId}`);
  assert.equal(db.get('runs', res.runId), undefined);
  assert.equal((await app.handle('GET', 'stats', {}, { days: '7' })).series.length, 7);
});
