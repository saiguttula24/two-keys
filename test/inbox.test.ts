import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuard, createInbox, isNotDone } from 'two-keys';
import { spy, wait } from './help.ts';

function setUp(patience?: number) {
  const inbox = createInbox();
  const run = createGuard({ rules: { pay: 'ask' }, ask: inbox.ask, patience }).start();
  return { inbox, run };
}

test('requests wait in the inbox until somebody answers', async () => {
  const { inbox, run } = setUp();
  const execute = spy();
  const calls = [run.call('pay', { n: 1 }, execute), run.call('pay', { n: 2 }, execute)];
  await wait(1);
  assert.deepEqual(inbox.waiting.map(({ args }) => args.n), [1, 2]);
  assert.equal(inbox.answer(inbox.waiting[1]!.id, { approved: true, by: 'Sai' }), true);
  assert.deepEqual(inbox.waiting.map(({ args }) => args.n), [1]);
  inbox.answer(inbox.waiting[0]!.id, { approved: false, by: 'Sai', reason: 'No' });
  assert.ok(isNotDone(await calls[0]));
  assert.equal(await calls[1], 'done');
  assert.deepEqual(execute.got, [{ n: 2 }]);
});

test('an answer to a request that is not waiting returns false', async () => {
  const { inbox, run } = setUp(20);
  assert.equal(inbox.answer('nobody-knows', { approved: true, by: 'Sai' }), false);
  const call = run.call('pay', {}, spy());
  await wait(1);
  const { id } = inbox.waiting[0]!;
  assert.ok(isNotDone(await call), 'the time is over');
  assert.equal(inbox.waiting.length, 0);
  assert.equal(inbox.answer(id, { approved: true, by: 'Sai' }), false);
});

test('an answer that comes too late returns false, also before the timer has noticed', async (t) => {
  const { inbox, run } = setUp(100);
  const call = run.call('pay', {}, spy());
  await wait(1);
  const { id } = inbox.waiting[0]!;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 200 });
  assert.equal(inbox.answer(id, { approved: true, by: 'Sai' }), false);
  assert.ok(isNotDone(await call));
});

test('listeners hear about every change until they stop, and each change is a new list', async () => {
  const { inbox, run } = setUp();
  const lists: (readonly unknown[])[] = [];
  const stop = inbox.subscribe(() => lists.push(inbox.waiting));
  const call = run.call('pay', {}, spy());
  await wait(1);
  assert.equal(inbox.waiting, inbox.waiting, 'the list stays the same between two changes');
  inbox.answer(inbox.waiting[0]!.id, { approved: true, by: 'Sai' });
  await call;
  assert.deepEqual(lists.map(({ length }) => length), [1, 0]);
  stop();
  void run.call('pay', { n: 2 }, spy());
  await wait(1);
  assert.equal(lists.length, 2);
  inbox.answer(inbox.waiting[0]!.id, { approved: false, by: 'Sai' });
});

test('a listener that throws means no, and leaves no request behind', async () => {
  const { inbox, run } = setUp();
  inbox.subscribe(() => { throw new Error('The page is gone'); });
  assert.ok(isNotDone(await run.call('pay', {}, spy())));
  assert.equal(inbox.waiting.length, 0);
});
