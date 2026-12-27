import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { checkLog, createGuard, isNotDone, type Log, type LogEntry } from 'two-keys';
import { logToFile, readLog } from 'two-keys/node';
import { spy } from './help.ts';

const folder = mkdtempSync(join(tmpdir(), 'two-keys-'));
after(() => rmSync(folder, { recursive: true }));

const pay = (log: Log, args: object = {}) => createGuard({ rules: { pay: 'allow' }, log }).start().call('pay', args as any, spy());

test('the file has one line of JSON for every entry, and only the owner may read it', async () => {
  const file = join(folder, 'new.jsonl');
  await pay(logToFile(file), { text: 'two\nlines' });
  assert.equal(readFileSync(file, 'utf8').split('\n').length, 3);
  assert.deepEqual(readLog(file).map(({ event }) => event), ['started', 'ran']);
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('after a restart the chain goes on', async () => {
  const file = join(folder, 'restart.jsonl');
  await pay(logToFile(file));
  await pay(logToFile(file));
  await pay(logToFile(file));
  assert.deepEqual(readLog(file).map(({ n }) => n), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(await checkLog(readLog(file)), { ok: true, entries: 6 });
});

test('a broken file stops the start and says where it is broken', async () => {
  const file = join(folder, 'broken.jsonl');
  await pay(logToFile(file), { amount: 5 });
  const good = readFileSync(file, 'utf8');
  const [first = '', second = ''] = good.split('\n');
  const broken: Record<string, [content: string, message: RegExp]> = {
    'a changed line': [good.replace('"amount":5', '"amount":6'), /line 1: This line was changed\. Find out why, then move the file away/],
    'a removed line': [`${second}\n`, /line 1: A line before this one is missing/],
    'a line that was cut off': [good.slice(0, -20), /line 2: This line is no log entry/],
    'a last line without its end': [good.slice(0, -1), /line 2: This line is no log entry/],
    'an empty line': [`${first}\n\n${second}\n`, /line 2: This line is no log entry/],
    'a name that is there twice': [good.replace('"by":"rule"', '"by":"Sai","by":"rule"'), /line 1: This line is no log entry/],
    'no JSON': ['hello\n', /line 1: This line is no log entry/],
  };
  for (const [name, [content, message]] of Object.entries(broken)) {
    writeFileSync(file, content);
    assert.throws(() => logToFile(file), message, name);
  }
});

test('a file whose folder does not exist stops the start', () => {
  assert.throws(() => logToFile(join(folder, 'nowhere', 'log.jsonl')), /ENOENT/);
});

test('a function around the log that forgets the old lines cannot break the file', async () => {
  const file = join(folder, 'around.jsonl');
  await pay(logToFile(file));
  const inner = logToFile(file);
  const result = await pay((entry) => inner(entry));
  assert.ok(isNotDone(result) && result.message.includes('The entry does not continue'));
  assert.equal(await pay(Object.assign((entry: LogEntry) => inner(entry), { last: inner.last })), 'done');
  assert.deepEqual(await checkLog(readLog(file)), { ok: true, entries: 4 });
});

test('when something else writes to the file, nothing runs any more', async () => {
  const file = join(folder, 'shared.jsonl');
  const log = logToFile(file);
  assert.equal(await pay(log), 'done');
  const other = logToFile(file);
  assert.equal(await pay(other), 'done');
  const result = await pay(log);
  assert.ok(isNotDone(result) && result.message.includes('Something else has written to'));
  assert.deepEqual(await checkLog(readLog(file)), { ok: true, entries: 4 });
  appendFileSync(file, 'x');
  assert.ok(isNotDone(await pay(other)));
  rmSync(file);
  assert.ok(isNotDone(await pay(other)));
});
