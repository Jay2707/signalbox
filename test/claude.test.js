// Runs an agent through the real SDK against a local stand-in for the API, to check the requests and the stream handling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp } from '../src/app.js';
import { createDb } from '../src/db.js';
import { createSimulated } from '../src/simulated.js';

const block = (index, start, deltas) => [
  { type: 'content_block_start', index, content_block: start },
  ...deltas.map(delta => ({ type: 'content_block_delta', index, delta })),
  { type: 'content_block_stop', index },
];
const reply = (blocks, stop, usage = {}) => [
  { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 1 } } },
  ...blocks.flat(),
  { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 500, ...usage } },
  { type: 'message_stop' },
];

test('an agent works through the SDK: thinking, a tool call, the result, the answer', async t => {
  const seen = [];
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    if (req.method === 'GET') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'claude-opus-5-6', type: 'model', display_name: 'x', created_at: '2026-01-01T00:00:00Z' }));
    seen.push({ body: JSON.parse(raw), beta: req.headers['anthropic-beta'] });
    const events = seen.length === 1
      ? reply([
        block(0, { type: 'thinking', thinking: '', signature: '' }, [{ type: 'thinking_delta', thinking: 'Look it up.' }, { type: 'signature_delta', signature: 'sig' }]),
        block(1, { type: 'tool_use', id: 'toolu_1', name: 'recall', input: {} }, [{ type: 'input_json_delta', partial_json: '{"query":' }, { type: 'input_json_delta', partial_json: '"refund policy"}' }]),
      ], 'tool_use')
      : reply([block(0, { type: 'text', text: '' }, [{ type: 'text_delta', text: 'Refunded ' }, { type: 'text_delta', text: 'in full.' }])], 'end_turn');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const before = { ...process.env };
  Object.assign(process.env, { ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`, ANTHROPIC_API_KEY: 'test' });
  const { createClaude } = await import('../src/claude.js');
  const app = createApp({ db: createDb(), claude: createClaude(), simulated: createSimulated({ pace: 0 }) });
  t.after(() => { app.end(); server.close(); process.env = before; });
  await app.begin();
  assert.equal((await app.handle('GET', 'state', {}, {})).provider.status, 'ready');

  const deltas = [];
  app.subscribe(m => m.type === 'delta' && deltas.push(m.text));
  const { id } = await app.handle('POST', 'agents/support/chat', { message: 'I was charged twice.', history: [] }, {});
  const run = await app.engine.finished(id);
  assert.equal(run.error, null);
  assert.equal(run.output, 'Refunded in full.');
  assert.equal(run.simulated, false);
  assert.equal(deltas.join(''), 'Look it up.Refunded in full.');
  // Two calls of 1,000 tokens in and 500 out, at $4 and $20 per million.
  assert.equal(run.cost.toFixed(4), '0.0280');

  const [first, second] = seen;
  assert.match(first.beta, /server-side-fallback/);
  assert.deepEqual(first.body.thinking, { type: 'adaptive', display: 'summarized' });
  assert.equal(first.body.fallbacks, 'default');
  assert.equal(first.body.betas, undefined);
  assert.deepEqual(first.body.tools.map(x => x.name), ['recall']);
  // The history only ever grows, and thinking goes back unchanged.
  assert.deepEqual(second.body.messages.slice(0, first.body.messages.length), first.body.messages);
  const [assistant, result] = second.body.messages.slice(-2);
  assert.equal(assistant.content[0].signature, 'sig');
  assert.deepEqual(assistant.content[1].input, { query: 'refund policy' });
  assert.equal(result.content[0].tool_use_id, 'toolu_1');
  assert.match(result.content[0].content, /Duplicate charges/);
});
