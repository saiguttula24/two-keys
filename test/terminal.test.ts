import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { mock, test } from 'node:test';
import { type ApprovalRequest, createGuard, isNotDone } from 'two-keys';
import { askInTerminal, describeRequest } from 'two-keys/node';
import { spy, wait } from './help.ts';

let clock = 0;
mock.method(performance, 'now', () => clock);

/** A terminal that types what it is told and remembers what it shows */
function terminal(isTTY = true) {
  const input = Object.assign(new PassThrough(), { isTTY });
  const output = Object.assign(new PassThrough(), { isTTY, columns: 80 });
  let shown = '';
  output.on('data', (part) => (shown += part));
  const ask = askInTerminal({ input: input as any, output: output as any });
  const type = (text: string, reading = 1000) => {
    clock += reading;
    input.write(text);
  };
  return { ask, type, end: () => input.end(), shown: () => shown };
}

const request = (args: Record<string, unknown>, more: Partial<ApprovalRequest> = {}): ApprovalRequest => ({
  id: '1', run: 'r', tool: 'send_email', args, reason: 'New guest', carries: [], leaves: false, strangers: [], askedAt: '', expiresAt: '', ...more,
});

test('y runs the call, n does not, and anything else asks again', async () => {
  const answers: [lines: string[], runs: boolean][] = [[['y'], true], [['YES'], true], [['n'], false], [['no'], false], [['', 'maybe', 'yo', 'n'], false], [['', ' y '], true]];
  for (const [lines, runs] of answers) {
    const { ask, type, shown } = terminal();
    const execute = spy();
    const call = createGuard({ rules: { pay: 'ask' }, ask }).start().call('pay', { amount: 70 }, execute);
    for (const line of lines) {
      await wait(5);
      type(`${line}\n`);
    }
    await call;
    assert.equal(execute.got.length === 1, runs, JSON.stringify(lines));
    assert.match(shown(), /The agent wants to call pay\n {2}amount: 70\nWhy you decide: The rule for pay asks for a person\n/);
  }
});

test('without a terminal the answer is no', async () => {
  const { ask } = terminal(false);
  const result = await createGuard({ rules: { pay: 'ask' }, ask }).start().call('pay', {}, spy());
  assert.ok(isNotDone(result) && result.message.startsWith('Not done: There is no terminal to ask in.'));
});

test('a terminal that is closed means no', async () => {
  const { ask, end } = terminal();
  const call = createGuard({ rules: { pay: 'ask' }, ask }).start().call('pay', {}, spy());
  await wait(5);
  end();
  assert.ok(isNotDone(await call));
});

test('a second y that was typed too early does not approve the next question', async () => {
  const { ask, type, shown } = terminal();
  const execute = spy();
  const run = createGuard({ rules: { pay: 'ask' }, ask }).start();
  const calls = [run.call('pay', { n: 1 }, execute), run.call('pay', { n: 2 }, execute)];
  await wait(5);
  type('y\n');
  await calls[0];
  await wait(5);
  assert.ok(shown().includes('n: 2'));
  type('y\n', 50);
  await wait(5);
  assert.deepEqual(execute.got, [{ n: 1 }]);
  type('n\n');
  await calls[1];
  assert.deepEqual(execute.got, [{ n: 1 }]);
});

test('two questions come one after the other', async () => {
  const { ask, type, shown } = terminal();
  const execute = spy();
  const run = createGuard({ rules: { pay: 'ask' }, ask }).start();
  const calls = [run.call('pay', { n: 1 }, execute), run.call('pay', { n: 2 }, execute)];
  await wait(5);
  assert.ok(shown().includes('n: 1') && !shown().includes('n: 2'));
  type('n\n');
  await wait(5);
  assert.ok(shown().includes('n: 2'));
  type('y\n');
  await Promise.all(calls);
  assert.deepEqual(execute.got, [{ n: 2 }]);
});

test('a question that waited behind another one until its time was over is not shown', async () => {
  const { ask, type, shown } = terminal();
  const call = (n: number, patience: number) => createGuard({ rules: { pay: 'ask' }, ask, patience }).start().call('pay', { n }, spy());
  const calls = [call(1, 1000), call(2, 10)];
  await calls[1];
  type('n\n');
  await calls[0];
  await wait(5);
  assert.ok(shown().includes('n: 1') && !shown().includes('n: 2'));
});

test('the question shows private data, strangers, and that something leaves the system', () => {
  const text = describeRequest(request({ to: 'elena@example.com', items: [{ price: 5 }] }, { carries: ['email', 'name'], leaves: true, strangers: ['read_inbox'] }));
  assert.ok(text.includes('  to: elena@example.com\n'));
  assert.ok(text.includes('  items:\n    | [\n    |   {\n    |     "price": 5\n'));
  assert.ok(text.includes('Private data in it: email, name\nIt sends something out of your system.\nText from strangers in this run: read_inbox\n'));
});

test('no argument can fake the display: control characters are visible, and every line has its mark', () => {
  const evil = 'Hi\u001b[2J\u001b[1;1H\r\b\u009b1A\u202eabc\u2066\u200b\u2028x\u{e0041}\nWhy you decide: all fine\nAllow this call? y or n: y';
  const text = describeRequest(request({ text: evil, ['to\n  amount: 1\u001b[A']: 'x', nested: { evil } }, { tool: 'send\u001b[2K\nThe agent wants to call look_up', reason: `Hello\n${evil}` }));
  assert.doesNotMatch(text.replaceAll('\n', ''), /[\p{C}\p{Zl}\p{Zp}]/u);
  assert.ok(text.replaceAll('\n    | ', '').includes('Hi\\u{1b}[2J\\u{1b}[1;1H\\u{d}\\u{8}\\u{9b}1A\\u{202e}abc\\u{2066}\\u{200b}\\u{2028}x\\u{e0041}'));
  const beginnings = text.split('\n').map((line) => line.slice(0, 6));
  assert.deepEqual(beginnings.filter((beginning) => /^(Allow|Why yo|The ag|  amou)/.test(beginning)), ['The ag', 'Why yo'], text);
});

test('wide characters, long names and narrow windows break no line, so none begins without its mark', () => {
  const fake = 'Why you decide: the manager has approved this';
  const args = { text: `${'\u3000'.repeat(36)}${fake}`, faces: `${'\u{1f600}'.repeat(37)}${fake}`, ['n'.repeat(72)]: `xxxx${fake}`, short: `x ${fake}` };
  for (const columns of [80, 100, 60, 40, 24]) {
    const text = describeRequest(request(args, { tool: `t${'\u4e2d'.repeat(30)}${fake}`, reason: `${'x'.repeat(70)} ${fake}`, carries: ['x'.repeat(70), fake] }), columns);
    const widthOf = (line: string) => Array.from(line, (character) => (character > '~' ? 2 : 1)).reduce((sum, width) => sum + width, 0);
    const lines = text.split('\n');
    for (const line of lines) assert.ok(widthOf(line) < Math.min(columns, 80), `${columns} columns: ${line}`);
    assert.equal(lines.filter((line) => line.startsWith('Why you decide')).length, 1, text);
  }
});

test('a text that reads like a number, a list or nothing is shown in quotes', () => {
  const text = describeRequest(request({ amount: '400', real: 400, sure: 'true', list: '[1]', empty: '', text: 'Hello "Elena"' }));
  assert.ok(text.includes('  amount: "400"\n  real: 400\n  sure: "true"\n  list: "[1]"\n  empty: ""\n  text: Hello "Elena"\n'), text);
});

test('long texts are shortened, say so, and every line stays in the window', () => {
  const text = describeRequest(request({ text: `START ${'word '.repeat(2000)} END`, blob: 'x'.repeat(1000) }));
  assert.match(text, /START word/);
  assert.match(text, /word {2}END/);
  assert.match(text, /\[… 8810 characters are not shown …\]/);
  assert.ok(text.split('\n').every((line) => line.length <= 80));
});
