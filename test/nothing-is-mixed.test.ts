import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLog, createGuard, isNotDone } from 'two-keys';
import { curiousPerson, memoryLog, spy } from './help.ts';

test('two runs share no placeholders', async () => {
  const guard = createGuard({ rules: { send: 'allow' } });
  const [first, second] = [guard.start(), guard.start()];
  assert.equal(first.hide('elena@example.com'), '[email 1]');
  assert.equal(second.show('[email 1]'), '[email 1]');
  assert.ok(isNotDone(await second.call('send', { to: '[email 1]' }, spy())));
  assert.equal(second.hide('mark@example.com'), '[email 1]');
  assert.equal(first.show('[email 1]'), 'elena@example.com');
  first.keep('name', 'Elena');
  assert.equal(second.hide('Elena'), 'Elena');
});

test('a kind of private data that one run knows is unknown in the others', () => {
  const guard = createGuard({ rules: {} });
  guard.start().keep('door code', '4711');
  assert.equal(guard.start().hide('[door code 1]'), '[door code 1]');
});

test('two runs share no limits and no strangers', async () => {
  const { requests, ask } = curiousPerson();
  const guard = createGuard({ rules: { read: { rule: 'allow', bringsStrangers: true }, send: { rule: 'allow', leaves: true } }, limits: { calls: 2 }, ask });
  const [first, second] = [guard.start(), guard.start()];
  await first.call('read', { n: 1 }, spy());
  await first.call('read', { n: 2 }, spy());
  assert.ok(isNotDone(await first.call('read', { n: 3 }, spy())));
  assert.equal(await second.call('send', {}, spy()), 'done');
  assert.equal(requests.length, 0);
});

test('two runs at the same time share one log without gaps', async () => {
  const { entries, log } = memoryLog();
  const guard = createGuard({ rules: { read: 'allow' }, log });
  const runs = [guard.start('a'), guard.start('b')];
  await Promise.all(runs.flatMap((run) => [1, 2, 3].map((n) => run.call('read', { n }, spy()))));
  assert.deepEqual(await checkLog(entries), { ok: true, entries: 12 });
  assert.equal(entries.filter(({ run }) => run === 'a').length, 6);
});

test('a run has the id that it was given, or one of its own', () => {
  const guard = createGuard({ rules: {} });
  assert.equal(guard.start('mail-7').id, 'mail-7');
  assert.notEqual(guard.start().id, guard.start().id);
});
