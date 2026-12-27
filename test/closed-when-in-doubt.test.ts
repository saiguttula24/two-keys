import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Approval, type Ask, createGuard, isNotDone, type Log } from 'two-keys';
import { memoryLog, spy, wait, yes } from './help.ts';

async function didRun(options: Partial<Parameters<typeof createGuard>[0]>, tool = 'refund'): Promise<boolean> {
  const execute = spy();
  const result = await createGuard({ rules: { refund: 'ask' }, ...options }).start().call(tool, { amount: 10 }, execute);
  assert.equal(isNotDone(result), execute.got.length === 0, 'the answer must say what happened');
  return execute.got.length > 0;
}

test('a rule that throws, rejects or gives no valid answer refuses the call, also if a person would say yes', async () => {
  const badRules: unknown[] = [
    () => { throw new Error('broken'); },
    async () => Promise.reject(new Error('broken')),
    () => undefined,
    () => null,
    () => true,
    () => 'Allow',
    () => ({ decision: 'yes' }),
    () => ['allow'],
    () => ({}),
  ];
  for (const rule of badRules) assert.equal(await didRun({ rules: { refund: rule as any }, ask: yes }), false, String(rule));
});

test('without anybody to ask, a call that needs a person does not run', async () => {
  assert.equal(await didRun({}), false);
});

test('only a clear yes with a name lets a call run', async () => {
  const badAnswers: unknown[] = [undefined, null, true, 'yes', {}, { approved: 'true', by: 'Sai' }, { approved: 1, by: 'Sai' }, { approved: true }, { approved: true, by: '' }];
  for (const answer of badAnswers) assert.equal(await didRun({ ask: async () => answer as Approval }), false, JSON.stringify(answer));
  assert.equal(await didRun({ ask: yes }), true);
});

test('a channel to the person that throws or rejects means no', async () => {
  assert.equal(await didRun({ ask: () => { throw new Error('offline'); } }), false);
  assert.equal(await didRun({ ask: async () => Promise.reject(new Error('offline')) }), false);
});

test('no answer in time means no, and a late yes changes nothing', async () => {
  let aborted = false;
  const late: Ask = async (_request, signal) => {
    signal.addEventListener('abort', () => (aborted = true));
    await wait(60);
    return { approved: true, by: 'Sai' };
  };
  const execute = spy();
  const result = await createGuard({ rules: { refund: 'ask' }, ask: late, patience: 20 }).start().call('refund', {}, execute);
  assert.ok(isNotDone(result) && result.message.startsWith('Not done: Nobody answered in time.'));
  assert.ok(aborted);
  await wait(60);
  assert.equal(execute.got.length, 0);
});

test('a yes after the time is no yes, also if the timer comes late because the computer was asleep', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const slept: Ask = async () => {
    t.mock.timers.setTime(1_000_000 + 6 * 60 * 1000);
    return { approved: true, by: 'Sai' };
  };
  assert.equal(await didRun({ ask: slept }), false);
});

test('if the log cannot keep a line, the call does not run, whichever line it is', async () => {
  for (const failing of ['asked', 'approved', 'started']) {
    const log: Log = ({ event }) => {
      if (event === failing) throw new Error('disk full');
    };
    assert.equal(await didRun({ ask: yes, log }), false, failing);
  }
  assert.equal(await didRun({ rules: { refund: 'allow' }, log: async () => Promise.reject(new Error('disk full')) }), false);
});

test('a log that works again lets calls run again', async () => {
  const { entries, log } = memoryLog();
  let full = true;
  const guard = createGuard({ rules: { refund: 'allow' }, log: (entry) => { if (full) throw new Error('disk full'); log(entry); } });
  const run = guard.start();
  assert.ok(isNotDone(await run.call('refund', {}, spy())));
  full = false;
  assert.equal(await run.call('refund', {}, spy()), 'done');
  assert.deepEqual(entries.map(({ n }) => n), [1, 2]);
});

test('if only the last line cannot be written, the model still learns that the tool has run', async () => {
  const log: Log = ({ event }) => {
    if (event === 'ran') throw new Error('disk full');
  };
  assert.equal(await createGuard({ rules: { refund: 'allow' }, log }).start().call('refund', {}, spy()), 'done');
});

test('a tool without a rule needs a person, and refuse as default refuses it', async () => {
  assert.equal(await didRun({}, 'delete_everything'), false);
  assert.equal(await didRun({ ask: yes }, 'delete_everything'), true);
  assert.equal(await didRun({ ask: yes, otherwise: 'refuse' }, 'delete_everything'), false);
});

test('names that every object has are tools without a rule, like any other', async () => {
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.equal(await didRun({ rules: {}, otherwise: 'allow' }, name), true, name);
    assert.equal(await didRun({ rules: {}, otherwise: 'refuse' }, name), false, name);
  }
});

test('a tool that does not exist is refused without asking a person', async () => {
  let asked = false;
  const { events, log } = memoryLog();
  const run = createGuard({ rules: {}, log, ask: async () => ((asked = true), { approved: true, by: 'Sai' }) }).start();
  const result = await run.call('open_vault', {}, undefined);
  assert.ok(isNotDone(result) && result.message.includes('There is no tool called open_vault.'));
  assert.equal(asked, false);
  assert.deepEqual(events(), ['refused']);
});

test('mistakes in the options are found at the start and not at the first call', () => {
  const mistakes: Record<string, unknown> = {
    'a misspelled decision': { rules: { refund: 'alow' } },
    'a missing decision': { rules: { refund: { leaves: true } } },
    'a misspelled setting': { rules: { refund: { rule: 'allow', leave: true } } },
    'no rule at all': { rules: { refund: undefined } },
    'a misspelled default': { rules: {}, otherwise: 'deny' },
    'a limit that never ends': { rules: {}, limits: { calls: Number.NaN } },
    'a limit that is text': { rules: {}, limits: { tools: { calls: '5' } } },
    'patience without end': { rules: {}, patience: Number.POSITIVE_INFINITY },
    'no patience': { rules: {}, patience: 0 },
    'patience as text': { rules: {}, patience: '1000' },
    'a misspelled option': { rules: {}, logs: () => {} },
    'a misspelled option for private data': { rules: {}, hide: { field: { name: ['guest'] } } },
    'a misspelled limit': { rules: {}, limits: { call: 5 } },
    'a pattern that does not exist': { rules: {}, hide: { patterns: ['emails'] } },
    'a field that is no list': { rules: {}, hide: { fields: { name: 'guest' } } },
    'a kind with a digit': { rules: {}, hide: { fields: { name2: ['guest'] } } },
  };
  for (const [name, options] of Object.entries(mistakes)) assert.throws(() => createGuard(options as any), TypeError, name);
});

test('a tool that never ends blocks no other call, and the log shows that it began', async () => {
  const { entries, log } = memoryLog();
  const run = createGuard({ rules: { slow: 'allow', fast: 'allow' }, log }).start();
  void run.call('slow', {}, () => new Promise(() => {}));
  assert.equal(await run.call('fast', {}, spy()), 'done');
  assert.deepEqual(entries.map(({ tool, event }) => `${tool} ${event}`), ['slow started', 'fast started', 'fast ran']);
});
