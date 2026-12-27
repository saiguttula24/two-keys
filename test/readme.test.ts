import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import ts from 'typescript';
import { createGuard, type LogEntry } from 'two-keys';
import { readLog } from 'two-keys/node';
import { memoryLog, spy } from './help.ts';

const root = resolve(import.meta.dirname, '..');
const readme = readFileSync(join(root, 'README.md'), 'utf8');
const blocksOf = (language: string) => Array.from(readme.matchAll(new RegExp(`^\`\`\`${language}\\n([^]*?)^\`\`\``, 'gm')), ([, code = '']) => code);
const blocks = blocksOf('ts');

/** What the blocks take from the program around them */
const AROUND = `
  declare var read_inbox: () => string[], look_up_booking: (args: { room: number }) => object, export_guest_list: () => object[];
  declare var send_email: (args: { to: string; text: string }) => string, refund: (args: { room: number; amount: number }) => string;
  declare var tools: { read_inbox: typeof read_inbox; send_email: typeof send_email; refund: typeof refund };
  declare var run: import('two-keys').Run, rules: import('two-keys').GuardOptions['rules'];
  declare var messages: unknown[], input: unknown[], message: any, response: any, model: any, question: string, id: string;
  declare var sdkTools: { refund: { description: string; execute: typeof refund } };
  declare function generateText(options: object): Promise<void>;
  declare function isPaid(room: number): Promise<boolean>;
  declare function show(requests: readonly import('two-keys').ApprovalRequest[]): void;
  declare function reply(text: string): void;
`;

const folder = mkdtempSync(join(root, 'test/readme-'));
const fileOf = (part: string) => join(folder, `block-${blocks.findIndex((block) => block.includes(part))}.ts`);

before(() => {
  writeFileSync(join(folder, 'around.d.ts'), AROUND);
  writeFileSync(join(folder, 'rules.ts'), "import type { GuardOptions } from 'two-keys';\nexport const rules: GuardOptions['rules'] = { refund: ({ amount }) => (amount > 0 && amount <= 50 ? 'allow' : 'ask') };\n");
  blocks.forEach((block, index) => writeFileSync(join(folder, `block-${index}.ts`), `${block}\nexport {};\n`));
});
after(() => rmSync(folder, { recursive: true }));

test('every block of TypeScript in the README compiles', () => {
  const { config } = ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const files = [...blocks.keys()].map((index) => join(folder, `block-${index}.ts`));
  const program = ts.createProgram([...files, join(folder, 'around.d.ts')], options);
  const problems = ts.getPreEmitDiagnostics(program).map(({ file, messageText }) => `${file?.fileName}: ${ts.flattenDiagnosticMessageText(messageText, '\n')}`);
  assert.deepEqual(problems, []);
  assert.ok(blocks.length >= 10);
});

test('the first example does what its comments say', async () => {
  const send = spy('Sent');
  const pay = spy('Paid');
  Object.assign(globalThis, {
    read_inbox: () => [], export_guest_list: () => [], send_email: send, refund: pay,
    look_up_booking: () => ({ guest: 'Elena Marsh', email: 'elena@example.com' }),
  });
  process.chdir(folder);
  await import(fileOf('askInTerminal()'));
  process.chdir(root);
  assert.deepEqual(send.got, [{ to: 'elena@example.com', text: 'Dear Elena Marsh, …' }]);
  assert.equal(pay.got.length, 0, 'a test has no terminal, so nobody could say yes');
  assert.deepEqual(readLog(join(folder, 'agent-log.jsonl')).map(({ event }) => event), ['started', 'ran', 'asked', 'denied', 'started', 'ran']);
});

test('the test for your own rules runs', () => {
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const output = execFileSync(process.execPath, ['--import', 'tsx', fileOf("from './rules.ts'")], { cwd: root, env, encoding: 'utf8' });
  assert.match(output, /the agent cannot refund more than 50 dollars by itself/);
});

test('the line of the log in the README is a real one', async () => {
  const [line = ''] = blocksOf('json');
  const shown = JSON.parse(line) as LogEntry;
  const { entries, log } = memoryLog();
  await createGuard({ rules: { refund: 'ask' }, log }).start('mail-7').call('refund', { room: 204, amount: 400 }, spy());
  const [real] = entries;
  assert.deepEqual(Object.keys(shown), Object.keys(real ?? {}));
  assert.deepEqual({ ...shown, n: real?.n, at: real?.at, call: real?.call, previous: real?.previous, hash: real?.hash }, real);
});

test('the commands in the README exist', () => {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  for (const [, script = ''] of readme.matchAll(/npm run (\w+)/g)) assert.ok(script in scripts, script);
  for (const [, file = ''] of readme.matchAll(/\]\(([\w./-]+\.\w+|LICENSE)\)/g)) assert.ok(readFileSync(join(root, file)), file);
});
