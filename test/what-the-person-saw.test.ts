import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ApprovalRequest, createGuard, createInbox, isNotDone } from 'two-keys';
import { curiousPerson, memoryLog, spy, wait, yes } from './help.ts';

test('changing the arguments while the person thinks does not change what runs', async () => {
  const inbox = createInbox();
  const execute = spy();
  const run = createGuard({ rules: { pay: 'ask' }, ask: inbox.ask }).start();
  const args = { to: 'Elena', items: [{ amount: 5 }] };
  const result = run.call('pay', args, execute);
  args.to = 'Mallory';
  args.items[0]!.amount = 5000;
  args.items.push({ amount: 1 });
  await wait(1);
  const [request] = inbox.waiting;
  assert.deepEqual(request?.args, { to: 'Elena', items: [{ amount: 5 }] });
  inbox.answer(request!.id, { approved: true, by: 'Sai' });
  await result;
  assert.deepEqual(execute.got, [{ to: 'Elena', items: [{ amount: 5 }] }]);
  assert.equal(execute.got[0], request?.args, 'the tool gets the very object that the person saw');
});

test('neither the rule nor the channel to the person can change the arguments', async () => {
  const execute = spy();
  const run = createGuard({
    rules: { pay: (args) => { args.items[0].amount = 1; return 'allow'; }, send: 'ask' },
    ask: async (request) => {
      (request.args as any).to.push('mallory@example.org');
      return { approved: true, by: 'Sai' };
    },
  }).start();
  assert.ok(isNotDone(await run.call('pay', { items: [{ amount: 9 }] }, execute)));
  assert.ok(isNotDone(await run.call('send', { to: ['a@example.com'] }, execute)));
  assert.equal(execute.got.length, 0);
});

test('a getter is read once, so it cannot show one value and run with another', async () => {
  const { requests, ask } = curiousPerson();
  const execute = spy();
  let reads = 0;
  const args = { get amount() { return reads++ === 0 ? 5 : 5000; } };
  await createGuard({ rules: { pay: 'ask' }, ask }).start().call('pay', args, execute);
  assert.deepEqual([requests[0]?.args, execute.got[0]], [{ amount: 5 }, { amount: 5 }]);
});

test('arguments that are no plain data do not run', async () => {
  const circle: Record<string, unknown> = {};
  circle.self = circle;
  const strange: Record<string, unknown> = {
    'toJSON shows something else': { amount: 5000, toJSON: () => ({ amount: 5 }) },
    'a date': { when: new Date() },
    'bytes': { file: new Uint8Array([1, 2]) },
    'a map': { items: new Map([['a', 1]]) },
    'not a number': { amount: Number.NaN },
    'a bigint': { amount: 5n },
    'a circle': circle,
    'a list instead of an object': [1, 2],
    'a text': 'amount=5',
    'a getter that throws': { get amount() { throw new Error('no'); } },
  };
  const { entries, log } = memoryLog();
  for (const [name, args] of Object.entries(strange)) {
    const execute = spy();
    const result = await createGuard({ rules: { pay: 'allow' }, log }).start().call('pay', args as any, execute);
    assert.ok(isNotDone(result), name);
    assert.equal(execute.got.length, 0, name);
  }
  assert.ok(entries.every(({ event, by }) => event === 'refused' && by === 'guard'));
});

test('a hidden prototype in the arguments does not run, because the person could not see it', async () => {
  const execute = spy();
  const run = createGuard({ rules: { pay: 'ask' }, ask: yes }).start();
  const result = await run.call('pay', JSON.parse('{"to":{"__proto__":{"admin":true}}}'), execute);
  assert.ok(isNotDone(result) && result.message.includes('__proto__'));
  assert.equal(execute.got.length, 0);
});

test('one yes is good for one call', async () => {
  const { requests, ask } = curiousPerson();
  const execute = spy();
  const run = createGuard({ rules: { pay: 'ask' }, ask }).start();
  await Promise.all([run.call('pay', { amount: 5 }, execute), run.call('pay', { amount: 5 }, execute)]);
  assert.equal(execute.got.length, 2);
  assert.equal(new Set(requests.map(({ id }) => id)).size, 2);
});

test('an answer counts for its own request, also when two wait at the same time', async () => {
  const inbox = createInbox();
  const execute = spy();
  const run = createGuard({ rules: { pay: 'ask' }, ask: inbox.ask }).start();
  const calls = [run.call('pay', { to: 'Elena' }, execute), run.call('pay', { to: 'Mallory' }, execute)];
  await wait(1);
  const forElena = inbox.waiting.find(({ args }) => args.to === 'Elena') as ApprovalRequest;
  assert.equal(inbox.answer(forElena.id, { approved: true, by: 'Sai' }), true);
  assert.equal(inbox.answer(forElena.id, { approved: true, by: 'Sai' }), false, 'answered is answered');
  inbox.answer(inbox.waiting[0]!.id, { approved: false, by: 'Sai' });
  await Promise.all(calls);
  assert.deepEqual(execute.got, [{ to: 'Elena' }]);
});

test('the person sees real values, the kinds of private data, whether it leaves, strangers, and until when to answer', async () => {
  const { requests, ask } = curiousPerson();
  const run = createGuard({ rules: { send: { rule: () => ({ decision: 'ask', reason: 'Mails to new guests' }), leaves: true } }, ask, patience: 1000 }).start('run-7');
  run.hide('Please write to me', 'mail');
  await run.call('send', { to: run.keep('name', 'Elena Marsh'), text: 'Call +1 415 555 0132' }, spy());
  const { id, askedAt, expiresAt, carries, ...rest } = requests[0]!;
  assert.deepEqual(rest, { run: 'run-7', tool: 'send', args: { to: 'Elena Marsh', text: 'Call +1 415 555 0132' }, reason: 'Mails to new guests', leaves: true, strangers: ['mail'] });
  assert.deepEqual([...carries].sort(), ['name', 'phone']);
  assert.equal(Date.parse(expiresAt) - Date.parse(askedAt), 1000);
  assert.match(id, /^[\da-f-]{36}$/);
});

test('the person learns that somebody has already said no to exactly this call', async () => {
  const reasons: string[] = [];
  const run = createGuard({ rules: { pay: 'ask' }, ask: async ({ reason }) => (reasons.push(reason), { approved: false, by: 'Sai' }) }).start();
  await run.call('pay', { a: 1, b: 2 }, spy());
  await run.call('pay', { b: 2, a: 1 }, spy());
  assert.equal(reasons[0], 'The rule for pay asks for a person');
  assert.match(reasons[1]!, /already said no to exactly this call/);
});
