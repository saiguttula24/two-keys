import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuard, type GuardOptions, isNotDone, type NotDone, type Run } from 'two-keys';
import { protectTools } from 'two-keys/ai-sdk';
import { answerToolUses } from 'two-keys/anthropic';
import { answerFunctionCalls, answerToolCalls } from 'two-keys/openai';

// `npm run types` checks this file: every @ts-expect-error has to be an error, everything else must not be one.

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const same = <A, B>(_: Same<A, B>) => {};

const tools = {
  look_up: async ({ room }: { room: number }) => ({ guest: 'Elena', room }),
  refund: (args: { amount: number; reason?: string }) => args.amount,
  read_inbox: () => ['a mail'],
};

function rulesKnowTheTools() {
  createGuard<typeof tools>({
    rules: {
      look_up: 'allow',
      refund: ({ amount, reason }) => {
        same<typeof amount, number>(true);
        same<typeof reason, string | undefined>(true);
        return amount <= 50 ? 'allow' : { decision: 'ask', reason: 'A lot of money' };
      },
      read_inbox: { rule: async (_args, { strangers }) => (strangers.length > 0 ? 'ask' : 'allow'), bringsStrangers: true },
    },
  });
  // @ts-expect-error: read_inbox has no rule
  createGuard<typeof tools>({ rules: { look_up: 'allow', refund: 'ask' } });
  // @ts-expect-error: no such tool
  createGuard<typeof tools>({ rules: { look_up: 'allow', refund: 'ask', read_inbox: 'allow', refnd: 'ask' } });
  // @ts-expect-error: no such argument
  createGuard<typeof tools>({ rules: { look_up: 'allow', refund: ({ amuont }) => (amuont > 5 ? 'ask' : 'allow'), read_inbox: 'allow' } });
}

function rulesWorkWithoutTheTools() {
  createGuard({ rules: { refund: ({ amount }) => (amount <= 50 ? 'allow' : 'ask'), other: { rule: 'ask', leaves: true, reveal: ['email'] } } });
  // @ts-expect-error: no such decision
  createGuard({ rules: { refund: 'maybe' } });
  // @ts-expect-error: a rule has to decide
  createGuard({ rules: { refund: () => undefined } });
  // @ts-expect-error: no such setting
  createGuard({ rules: { refund: { rule: 'ask', leave: true } } });
}

async function resultsAreTheResultOfTheToolOrNotDone(run: Run) {
  const guarded = run.protect(tools);
  const found = await guarded.look_up({ room: 204 });
  same<typeof found, { guest: string; room: number } | NotDone>(true);
  if (isNotDone(found)) same<typeof found.message, string>(true);
  else same<typeof found, { guest: string; room: number }>(true);

  const mails = await guarded.read_inbox();
  same<typeof mails, string[] | NotDone>(true);
  const amount = await run.call('refund', { amount: 5 }, tools.refund);
  same<typeof amount, number | NotDone>(true);
  // @ts-expect-error: a room is a number
  await guarded.look_up({ room: '204' });
  // @ts-expect-error: no such tool
  guarded.look_down;
}

interface Refund {
  room: number;
  amount: number;
  note?: string;
}
interface Mail {
  to: string;
  text: string;
}
const desk = {
  refund: ({ amount }: Refund) => amount,
  send_email: async (mail: Mail) => `Sent to ${mail.to}`,
};

async function argumentsCanBeInterfaces(run: Run) {
  const rules: GuardOptions<typeof desk>['rules'] = {
    refund: ({ amount, note }) => {
      same<typeof amount, number>(true);
      same<typeof note, string | undefined>(true);
      return 'ask';
    },
    send_email: { rule: ({ to }) => (to.endsWith('@example.com') ? 'allow' : 'ask'), leaves: true },
  };
  createGuard<typeof desk>({ rules });

  const refund: Refund = { room: 204, amount: 5 };
  const mail: Mail = { to: 'elena@example.com', text: 'Hello' };
  const paid = await run.call('refund', refund, desk.refund);
  same<typeof paid, number | NotDone>(true);
  const sent = await run.call('send_email', mail, desk.send_email);
  same<typeof sent, string | NotDone>(true);
  const guarded = run.protect(desk);
  same<typeof guarded.refund, (args: Refund) => Promise<number | NotDone>>(true);
  await guarded.send_email(mail);
  // @ts-expect-error: a mail needs a text
  await guarded.send_email({ to: 'elena@example.com' });
  // @ts-expect-error: a refund is no mail
  await run.call('send_email', refund, desk.send_email);

  await answerToolCalls(run, [], desk);
  await answerFunctionCalls(run, [], desk);
  await answerToolUses(run, [], desk);
  const sdkTools = protectTools(run, { refund: { execute: async (input: Refund) => input.amount } });
  same<Parameters<typeof sdkTools.refund.execute>[0], Refund>(true);
}

test('the types are checked by the compiler', () => {
  assert.equal([rulesKnowTheTools, rulesWorkWithoutTheTools, resultsAreTheResultOfTheToolOrNotDone, argumentsCanBeInterfaces].length, 4);
});
