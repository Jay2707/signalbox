import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The browser finds the shared code under /shared; here it is in src.
registerHooks({ resolve: (s, c, next) => next(s.startsWith('./shared/') ? new URL(`../src/${s.slice(9)}`, import.meta.url).href : s, c) });
const { TRAVEL, lastMoment, stepsAt, timetable } = await import('../public/story.js');

const node = (id, type = 'agent') => ({ id, type });
const graph = { nodes: [node('start', 'start'), node('a'), node('ok', 'approval'), node('out', 'output'), node('no')], edges: [['start', 'a'], ['a', 'ok'], ['ok', 'out', 'approved'], ['ok', 'no', 'rejected']].map(([from, to, when]) => ({ id: `${from}-${to}`, from, to, ...(when && { when }) })) };
const done = (startedAt, endedAt, more) => ({ status: 'done', startedAt, endedAt, ...more });
const run = { graph, endedAt: 9001, steps: { start: done(1000, 1000), a: done(1000, 1500), ok: done(1500, 9000, { route: 'approved' }), out: done(9000, 9001), no: { status: 'skipped' } } };

test('trains leave when a step is done, but never before the train that brought the work', () => {
  const t = timetable(graph, run.steps);
  assert.deepEqual(t['start-a'], [1000, 1000 + TRAVEL]);
  assert.ok(t['a-ok'][0] > t['start-a'][1], 'step a took 0.5 s, its train still waits for the first one');
  assert.equal(t['ok-out'][0], 9000);
  assert.equal(t['ok-no'], undefined);
  assert.equal(lastMoment(run), 9000 + TRAVEL);
});

test('a replay shows each step as it stood at that moment', () => {
  const at = t => Object.fromEntries(Object.entries(stepsAt(run, t)).map(([k, s]) => [k, s.status]));
  assert.deepEqual(at(1200), { start: 'done', a: 'running' });
  assert.deepEqual(at(5000), { start: 'done', a: 'done', ok: 'waiting' });
  assert.equal(at(9500).no, 'skipped');
  assert.equal(stepsAt(run, 1200).a.output, undefined);
});

test('steps kept from an earlier run have their trains in place from the start', () => {
  assert.deepEqual(timetable(graph, { ...run.steps, start: { ...run.steps.start, reused: true } })['start-a'], [-Infinity, -Infinity]);
});

test('the time axis squeezes a long wait and goes both ways', async () => {
  const { axis } = await import('../public/story.js');
  const long = { ...run, endedAt: 3_600_001, steps: { ...run.steps, ok: done(1500, 3_600_000, { route: 'approved' }), out: done(3_600_000, 3_600_001) } };
  const x = axis(long, 4_000_000);
  assert.equal(x.pos(1000), 0);
  assert.equal(x.pos(long.endedAt + TRAVEL), 1);
  assert.ok(x.pos(3_600_000) - x.pos(9000) < 0.05, 'an hour of waiting is a sliver');
  for (const t of [1200, 3000, 1_000_000, 3_601_000]) assert.ok(Math.abs(x.time(x.pos(t)) - t) < 1);
});

test('replayed text appears bit by bit', async () => {
  const { wordsAt } = await import('../public/story.js');
  const events = [{ nodeId: 'a', type: 'prompt', at: 1000 }, { nodeId: 'a', type: 'text', text: '0123456789', at: 2000 }];
  assert.equal(wordsAt(events, 'a', 1500), '01234');
  assert.equal(wordsAt(events, 'a', 2500), '0123456789');
  assert.equal(wordsAt(events, 'b', 1500), '');
});

test('the tape shows the end of the last paragraph, without markup', async () => {
  const { tapeLine } = await import('../public/story.js');
  assert.equal(tapeLine('Web search: client portals?\n\nThree findings'), 'Three findings');
  assert.equal(tapeLine('Web search: client portals?\n\n'), 'Web search: client portals?');
  assert.equal(tapeLine('They (mostly) agree. [Page A](https://example.com/a), [Page B](https://exam'), 'They (mostly) agree. Page A, Page B');
  assert.equal(tapeLine(`**One** ${'more word '.repeat(8)}`), '…more word more word more word more word');
  assert.equal(tapeLine('| Item | Low |\n| :--- | ---: |\n| Setup'), 'Item Low Setup');
  assert.equal(tapeLine('| Item | Low |\n| :'), 'Item Low');
  assert.equal(tapeLine(undefined), '');
});
