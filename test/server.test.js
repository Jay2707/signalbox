// Starts the real server on a free port and checks what must never be let through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 4000 + Math.floor(Math.random() * 1000);
const send = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
  const r = request({ port: PORT, host: '127.0.0.1', path, method, headers: { host: `localhost:${PORT}`, ...headers } }, res => {
    let text = '';
    res.on('data', d => { text += d; }).on('end', () => ok({ status: res.statusCode, text, headers: res.headers }));
  });
  r.on('error', no);
  r.end(body);
});

test('server', async t => {
  const data = mkdtempSync(join(tmpdir(), 'signalbox-'));
  const env = { ...process.env, PORT, SIGNALBOX_DATA: data };
  const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { proc.kill(); rmSync(data, { recursive: true, force: true }); });
  await new Promise(ok => proc.stdout.once('data', ok));
  const json = { 'content-type': 'application/json' };

  assert.equal((await send('/')).status, 200);
  assert.match((await send('/api/state')).headers['content-type'], /json/);
  assert.equal((await send('/api/state', { headers: { host: 'evil.example' } })).status, 403, 'another host name (DNS rebinding)');
  assert.equal((await send('/api/plan', { method: 'POST', headers: { ...json, origin: 'https://evil.example' }, body: '{}' })).status, 403, 'another site');
  assert.equal((await send('/api/workflows/brief/run', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415, 'a plain form post');
  for (const path of ['/../server.js', '/shared/../server.js', '/%2e%2e/package.json', '/shared/%2e%2e/server.js']) assert.equal((await send(path)).status, 404, path);
  assert.equal((await send('/hooks/nope/deadbeef', { method: 'POST', body: 'x' })).status, 404);

  const made = JSON.parse((await send('/api/triggers', { method: 'POST', headers: json, body: JSON.stringify({ name: 'Form', kind: 'webhook', workflowId: 'triage', input: '', on: true }) })).text);
  assert.equal((await send(`/hooks/${made.id}/${'0'.repeat(32)}`, { method: 'POST', body: 'x' })).status, 404, 'a wrong secret');
  const hook = await send(`/hooks/${made.id}/${made.secret}`, { method: 'POST', headers: { host: 'example.org' }, body: 'I was charged twice.' });
  assert.equal(hook.status, 202);
  assert.ok(JSON.parse(hook.text).runId);
});
