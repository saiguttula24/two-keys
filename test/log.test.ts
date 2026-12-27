import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { checkLog, createGuard, type Log, type LogEntry } from 'two-keys';
import { memoryLog, no, spy, wait, yes } from './help.ts';

async function sampleLog(): Promise<LogEntry[]> {
  const { entries, log } = memoryLog();
  const run = createGuard({ rules: { look_up: 'allow', refund: 'ask' }, ask: yes, log }).start('run-1');
  await run.call('look_up', { room: 204, 2: 'b', 1: 'a', 'ü': null, text: 'line\n\u2028"\ud800' }, spy());
  await run.call('refund', { amount: 10.5 }, spy());
  await run.call('look_up', {}, () => { throw new Error('offline'); });
  return entries;
}

test('every step is written down: who decided, why, and how it ended', async () => {
  const { entries, log } = memoryLog();
  const run = createGuard({ rules: { look_up: 'allow', refund: 'ask', wipe: 'refuse' }, ask: async ({ args }) => ({ approved: args.amount === 1, by: 'Sai', reason: 'Too much' }), log }).start('run-1');
  await run.call('look_up', { room: 204 }, spy());
  await run.call('refund', { amount: 1 }, spy());
  await run.call('refund', { amount: 2 }, spy());
  await run.call('wipe', {}, spy());
  await run.call('look_up', {}, () => { throw new Error('offline'); });
  const lines = entries.map(({ event, tool, args, by, reason }) => [event, tool, args, by, reason]);
  const asks = 'The rule for refund asks for a person';
  assert.deepEqual(lines, [
    ['started', 'look_up', { room: 204 }, 'rule', undefined],
    ['ran', 'look_up', undefined, undefined, undefined],
    ['asked', 'refund', { amount: 1 }, 'rule', asks],
    ['approved', 'refund', undefined, 'Sai', undefined],
    ['started', 'refund', { amount: 1 }, 'Sai', undefined],
    ['ran', 'refund', undefined, undefined, undefined],
    ['asked', 'refund', { amount: 2 }, 'rule', asks],
    ['denied', 'refund', undefined, 'Sai', 'Too much'],
    ['refused', 'wipe', {}, 'rule', 'The rule for wipe does not allow this'],
    ['started', 'look_up', {}, 'rule', undefined],
    ['failed', 'look_up', undefined, undefined, 'offline'],
  ]);
  assert.ok(entries.every(({ run, call, at }) => run === 'run-1' && call && new Date(at).toISOString() === at));
  assert.equal(new Set(entries.map(({ call }) => call)).size, 5);
  assert.equal(typeof entries.at(-1)?.took, 'number');
});

test('the request that a person sees has the same id as the call in the log', async () => {
  const { entries, log } = memoryLog();
  let id = '';
  await createGuard({ rules: {}, log, ask: async (request) => ((id = request.id), { approved: true, by: 'Sai' }) }).start().call('pay', {}, spy());
  assert.equal(entries[0]?.call, id);
});

test('entries stay in order when calls run at the same time and the log is slow', async () => {
  const entries: LogEntry[] = [];
  const slow: Log = async (entry) => {
    await wait(entry.n % 3);
    entries.push(entry);
  };
  const run = createGuard({ rules: {}, otherwise: 'allow', log: slow }).start();
  await Promise.all(Array.from({ length: 10 }, (_, n) => run.call('look_up', { n }, () => wait(5 - (n % 5)))));
  assert.deepEqual(entries.map(({ n }) => n), Array.from({ length: 20 }, (_, index) => index + 1));
  assert.deepEqual(await checkLog(entries), { ok: true, entries: 20 });
});

test('several guards can share one log', async () => {
  const { entries, log } = memoryLog();
  const guards = [createGuard({ rules: {}, otherwise: 'allow', log }), createGuard({ rules: {}, ask: no, log })];
  await Promise.all(guards.map((guard) => guard.start().call('look_up', {}, spy())));
  assert.deepEqual(await checkLog(entries), { ok: true, entries: 4 });
});

test('a log is still right after it was saved as JSON and read again', async () => {
  const entries = await sampleLog();
  const read = entries.map((entry) => JSON.parse(JSON.stringify(entry)));
  assert.deepEqual(await checkLog(read), { ok: true, entries: 8 });
  const reordered = read.map((entry) => Object.fromEntries(Object.entries(entry).reverse()) as unknown as LogEntry);
  assert.equal((await checkLog(reordered)).ok, true, 'the order of the fields means nothing');
});

test('the hash is SHA-256 of the JSON with sorted fields, so any other program can check it', async () => {
  const { entries, log } = memoryLog();
  await createGuard({ rules: { pay: 'allow' }, log }).start('r').call('pay', { b: [1, { d: 1, c: 2 }], a: 'x' }, spy());
  const { at, call, hash } = entries[0]!;
  const text = `{"args":{"a":"x","b":[1,{"c":2,"d":1}]},"at":"${at}","by":"rule","call":"${call}","event":"started","n":1,"previous":"${'0'.repeat(64)}","run":"r","tool":"pay"}`;
  assert.equal(hash, createHash('sha256').update(text).digest('hex'));
});

test('a changed line is found, whatever was changed', async () => {
  const entries = await sampleLog();
  const changes: Partial<LogEntry>[] = [
    { by: 'Eve' }, { event: 'denied' }, { at: '2020-01-01T00:00:00.000Z' }, { n: 5 }, { args: { amount: 10 } }, { reason: undefined }, { previous: '1'.repeat(64) },
    { hash: '1'.repeat(64) }, { extra: 1 } as Partial<LogEntry>, { args: undefined },
  ];
  for (const change of changes) {
    const result = await checkLog(entries.with(2, { ...entries[2]!, ...change }));
    assert.deepEqual(result, { ok: false, entry: 3, problem: 'This line was changed.' }, JSON.stringify(change));
  }
});

test('removed, added and swapped lines are found, also when somebody calculates new hashes', async () => {
  const entries = await sampleLog();
  const problem = async (changed: LogEntry[]) => {
    const result = await checkLog(changed);
    return result.ok ? 'none' : `${result.entry}: ${result.problem}`;
  };
  assert.equal(await problem(entries.toSpliced(3, 1)), '4: A line before this one is missing.');
  assert.equal(await problem(entries.slice(1)), '1: A line before this one is missing.');
  assert.equal(await problem(entries.toSpliced(3, 0, entries[3]!)), '5: This line was added or moved.');
  assert.equal(await problem(entries.with(3, entries[4]!).with(4, entries[3]!)), '4: A line before this one is missing.');
  assert.equal(await problem([...entries, ...(await sampleLog())]), '9: This line was added or moved.');
  const { hash: _, ...forged } = { ...entries[3]!, by: 'Eve' };
  const sorted = JSON.stringify(Object.fromEntries(Object.entries(forged).filter(([, value]) => value !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))));
  const withNewHash = { ...forged, hash: createHash('sha256').update(sorted).digest('hex') };
  assert.equal(await problem(entries.with(3, withNewHash)), '5: The line before this one was replaced.');
});

test('a log that was cut off at the end is found with a hash that was kept elsewhere', async () => {
  const entries = await sampleLog();
  const { hash } = entries.at(-1)!;
  assert.deepEqual(await checkLog(entries, hash), { ok: true, entries: 8 });
  assert.equal((await checkLog(entries.slice(0, 6))).ok, true, 'the lines alone cannot tell');
  assert.deepEqual(await checkLog(entries.slice(0, 6), hash), { ok: false, entry: 7, problem: 'The entry with the known hash is missing.' });
});

test('an empty log is right, and what is no entry is a problem and no crash', async () => {
  assert.deepEqual(await checkLog([]), { ok: true, entries: 0 });
  for (const strange of [null, 'text', 5, {}, []]) assert.deepEqual(await checkLog([strange as any]), { ok: false, entry: 1, problem: 'This line is no log entry.' });
});

test('entries are frozen, so the log function cannot change them', async () => {
  let frozen = false;
  await createGuard({ rules: { pay: 'allow' }, log: (entry) => void (frozen = Object.isFrozen(entry) && (!entry.args || Object.isFrozen(entry.args))) }).start().call('pay', { a: 1 }, spy());
  assert.ok(frozen);
});
