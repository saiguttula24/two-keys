import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { createGuard, isNotDone, type Limits } from 'two-keys';
import { memoryLog, spy } from './help.ts';

/** How many of these calls run */
async function count(limits: Limits | undefined, calls: [tool: string, args: any][]): Promise<number> {
  const rules = Object.fromEntries(Object.keys(limits?.tools ?? {}).map((tool) => [tool, 'allow' as const]));
  const run = createGuard({ rules, otherwise: 'allow', limits }).start();
  const execute = spy();
  // All at once, because a model can ask for many calls in one message
  await Promise.all(calls.map(([tool, args]) => run.call(tool, args, execute)));
  return execute.got.length;
}
const different = (length: number, tool = 'look_up') => Array.from({ length }, (_, n): [string, any] => [tool, { n }]);

test('a run has 50 calls, or as many as you say', async () => {
  assert.equal(await count(undefined, different(60)), 50);
  assert.equal(await count({ calls: 7 }, different(60)), 7);
  assert.equal(await count({ calls: 0 }, different(3)), 0);
});

test('the same call may run three times, whatever the order of its arguments and the spelling of its placeholders', async () => {
  assert.equal(await count(undefined, Array.from({ length: 5 }, (_, n) => ['look_up', n % 2 ? { a: 1, b: [2] } : { b: [2], a: 1 }])), 3);
  const run = createGuard({ rules: { send: 'allow' }, limits: { repeats: 1 } }).start();
  run.hide('elena@example.com');
  assert.equal(await run.call('send', { to: '[email 1]' }, spy()), 'done');
  for (const to of ['[Email1]', 'elena@example.com']) assert.ok(isNotDone(await run.call('send', { to }, spy())), to);
});

test('the same arguments for another tool are another call', async () => {
  assert.equal(await count({ repeats: 1 }, [['a', {}], ['b', {}], ['a', { b: 1 }], ['a', { b: '1' }]]), 4);
});

test('a tool can have its own limit', async () => {
  assert.equal(await count({ tools: { send: 2 } }, [...different(5, 'send'), ...different(5)]), 7);
  assert.equal(await count({ tools: { constructor: 1 } as any }, different(3, 'toString')), 3);
});

test('calls that were refused count, so an agent cannot try forever', async () => {
  const { entries, log } = memoryLog();
  const run = createGuard({ rules: { pay: 'refuse' }, otherwise: 'allow', limits: { calls: 3 }, log }).start();
  await run.call('pay', { n: 1 }, spy());
  await run.call('nothing', { n: 2 }, undefined);
  await run.call('look_up', 'no JSON' as any, spy());
  const result = await run.call('look_up', {}, spy());
  assert.ok(isNotDone(result) && result.message.startsWith('Not allowed: This run has used all of its 3 calls.'));
  assert.deepEqual(entries.map(({ by }) => by), ['rule', 'guard', 'guard', 'limit']);
});

test('a model that sends broken JSON a few times can still send the right call', async () => {
  const run = createGuard({ rules: { look_up: 'allow' } }).start();
  for (const broken of ['{', '{"a"', 'x']) await run.call('look_up', broken as any, spy());
  assert.equal(await run.call('look_up', {}, spy()), 'done');
});

test('calls over the limit are not kept, so an agent that never stops cannot fill the memory', async () => {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  const run = createGuard({ rules: { send: 'allow' }, limits: { calls: 2 }, hide: { patterns: 'none' } }).start();
  collect();
  const before = process.memoryUsage().heapUsed;
  for (let n = 0; n < 400; n++) await run.call('send', { n, text: 'x'.repeat(250_000) }, spy());
  collect();
  const megabytes = (process.memoryUsage().heapUsed - before) / 1e6;
  assert.ok(megabytes < 30, `400 calls of 250 kB left ${Math.round(megabytes)} MB behind`);
});

test('a limit for a tool without a rule is noticed at the start, because its name is probably misspelled', () => {
  assert.throws(() => createGuard({ rules: { send_email: 'ask' }, limits: { tools: { send_mail: 5 } } }), /there is no rule for send_mail/);
  assert.doesNotThrow(() => createGuard({ rules: { send_email: 'ask' }, limits: { tools: { send_email: 5 } } }));
});
