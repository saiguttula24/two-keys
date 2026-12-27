import { checkLog, createGuard, createInbox, isNotDone, type LogEntry } from 'two-keys';
import { protectTools } from 'two-keys/ai-sdk';
import { answerToolUses } from 'two-keys/anthropic';
import { answerFunctionCalls, answerToolCalls } from 'two-keys/openai';

const entries: LogEntry[] = [];
const inbox = createInbox();
inbox.subscribe(() => inbox.waiting.forEach(({ id }) => inbox.answer(id, { approved: true, by: 'Sai' })));

const tools = { refund: ({ amount }: { amount: number }) => `${amount} dollars for elena@example.com` };
const guard = createGuard<typeof tools>({
  rules: { refund: ({ amount }) => (amount <= 50 ? 'allow' : 'ask') },
  ask: inbox.ask,
  log: (entry) => void entries.push(entry),
});
const run = guard.start();

const result = await run.protect(tools).refund({ amount: 70 });
if (isNotDone(result) || result !== '70 dollars for [email 1]') throw new Error(`Wrong result: ${JSON.stringify(result)}`);
const check = await checkLog(entries);
if (!check.ok || check.entries !== 4) throw new Error('The log is wrong');

const call = { id: '1', name: 'refund', arguments: '{"amount":5}' };
const answers = [
  await answerToolCalls(run, [{ id: '1', function: call }], tools),
  await answerFunctionCalls(run, [{ type: 'function_call', call_id: '1', ...call }], tools),
  await answerToolUses(run, [{ type: 'tool_use', input: { amount: 5 }, ...call }], tools),
  await protectTools(run, { refund: { execute: tools.refund } }).refund.execute({ amount: 6 }),
];
if (!answers.every((answer) => JSON.stringify(answer).includes('[email 1]'))) throw new Error(`Wrong answers: ${JSON.stringify(answers)}`);
