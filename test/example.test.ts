import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { promisify } from 'node:util';
import { checkLog } from 'two-keys';
import { readLog } from 'two-keys/node';

const root = resolve(import.meta.dirname, '..');
const folder = mkdtempSync(join(tmpdir(), 'two-keys-'));
after(() => rmSync(folder, { recursive: true }));

test('the example runs with the pretend model, and without a person nothing leaves the hotel', async () => {
  const file = join(folder, 'front-desk.log');
  const { MODEL_URL: _, ...env } = process.env;
  const example = promisify(execFile)(process.execPath, ['--import', 'tsx', 'examples/front-desk.ts'], { cwd: root, env: { ...env, LOG_FILE: file }, timeout: 20_000 });
  example.child.stdin?.end();
  const { stdout } = await example;
  assert.match(stdout, /Mail to Elena Marsh: Not done: There is no terminal to ask in/);
  assert.match(stdout, /Door code for the second mail: Not done/);
  assert.match(stdout, /Guest list for the third mail: Not allowed/);

  const entries = readLog(file);
  assert.deepEqual(await checkLog(entries), { ok: true, entries: 9 });
  assert.deepEqual(entries.filter(({ event }) => event === 'ran').map(({ tool }) => tool), ['read_inbox', 'look_up_booking']);
  assert.doesNotMatch(readFileSync(file, 'utf8'), /Marsh|@|\+1|1111 1111/);
});

test('the example is as short as the README says', () => {
  assert.ok(readFileSync(join(root, 'examples/front-desk.ts'), 'utf8').split('\n').length < 100);
});
