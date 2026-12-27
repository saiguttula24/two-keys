import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ask, createGuard, type GuardOptions, isNotDone } from 'two-keys';
import { no, spy } from './help.ts';

async function answerOf(options: Partial<GuardOptions>, args: any = {}, tool = 'refund'): Promise<string> {
  const result = await createGuard({ rules: {}, ...options }).start().call(tool, args, spy());
  assert.ok(isNotDone(result));
  return result.message;
}
const GIVE_UP = 'Do not try to reach the same in another way. Tell the user what was not done and why.';

test('a no from a rule says so, with the reason of the rule', async () => {
  assert.equal(await answerOf({ rules: { refund: 'refuse' } }), `Not allowed: The rule for refund does not allow this. ${GIVE_UP}`);
  assert.equal(await answerOf({ rules: { refund: () => ({ decision: 'refuse', reason: 'Refunds need an invoice.' }) } }), `Not allowed: Refunds need an invoice. ${GIVE_UP}`);
  assert.equal(await answerOf({ otherwise: 'refuse' }), `Not allowed: There is no rule for refund. ${GIVE_UP}`);
});

test('a no from a person says so, with the reason of the person', async () => {
  const because: Ask = async () => ({ approved: false, by: 'Sai', reason: 'We do not know this guest' });
  assert.equal(await answerOf({ ask: because }), `A person said no: We do not know this guest. ${GIVE_UP}`);
  assert.equal(await answerOf({ ask: no }), `A person said no. ${GIVE_UP}`);
});

test('no answer is not the same as a no', async () => {
  assert.equal(await answerOf({}), `Not done: A person has to decide, but nobody can be asked. ${GIVE_UP}`);
  assert.equal(await answerOf({ ask: () => new Promise(() => {}), patience: 5 }), `Not done: Nobody answered in time. ${GIVE_UP}`);
  assert.equal(await answerOf({ ask: async () => ({ approved: false, by: 'nobody' }) }), `Not done: Nobody decided. ${GIVE_UP}`);
});

test('mistakes that the model can correct say how', async () => {
  const correct = 'Correct it and call the tool again.';
  assert.equal(await answerOf({}, { to: '[email 7]' }), `Not done: There is no [email 7]. Use only placeholders that you have read, written exactly like that. ${correct}`);
  assert.equal(await answerOf({}, '{"to": '), `Not done: The arguments must be a JSON object. ${correct}`);
});

test('a log that fails says so, with the cause for the developer', async () => {
  const message = await answerOf({ rules: { refund: 'allow' }, log: () => { throw new Error('ENOSPC: no space left'); } });
  assert.match(message, /^The guard could not check this call or write it down, so it did not run: ENOSPC: no space left\./);
});

test('isNotDone knows the answers of the guard from a tool that answers in the same shape', async () => {
  const run = createGuard({ rules: { read_todo: 'allow' } }).start();
  const todo = await run.call('read_todo', {}, () => ({ done: false, message: 'Water the plants' }));
  assert.equal(isNotDone(todo), false);
  for (const other of [undefined, null, 'text', { done: false, message: '' }]) assert.equal(isNotDone(other), false);
});
