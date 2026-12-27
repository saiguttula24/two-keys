import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuard, isNotDone } from 'two-keys';
import { protectTools } from 'two-keys/ai-sdk';
import { answerToolUses } from 'two-keys/anthropic';
import { answerFunctionCalls, answerToolCalls } from 'two-keys/openai';
import { curiousPerson, memoryLog, spy, wait } from './help.ts';

const EMAIL = 'elena@example.com';

function setUp() {
  const { entries, log } = memoryLog();
  const { requests, ask } = curiousPerson();
  const run = createGuard({ rules: { look_up: 'allow', slow: 'allow', send: 'ask', wipe: 'refuse', nothing: 'allow' }, log, ask }).start();
  const wiped = spy();
  const sent = spy();
  const tools = {
    look_up: ({ room }: { room: number }) => ({ room, mail: EMAIL }),
    slow: async () => { await wait(10); return 'slow'; },
    send: sent,
    nothing: () => undefined,
    wipe: wiped,
  };
  return { run, tools, sent, wiped, entries, requests };
}

const use = (id: string, name: string, input: unknown, type = 'tool_use') => ({ type, id, name, input });
const call = (id: string, name: string, args: string) => ({ id, type: 'function' as const, function: { name, arguments: args } });

test('OpenAI: every call gets its answer as text, in the order of the calls', async () => {
  const { run, tools, wiped, sent } = setUp();
  const answers = await answerToolCalls(run, [
    call('1', 'slow', ''),
    call('2', 'look_up', '{"room":204}'),
    call('3', 'wipe', '{}'),
    call('4', 'look_up', '{"room":'),
    call('5', 'open_vault', '{}'),
    call('6', 'constructor', '{}'),
    call('7', 'nothing', '{}'),
    { id: '8', custom: { name: 'send', input: 'free text' } },
    { id: '9' },
  ], tools);
  assert.deepEqual(answers.map(({ role, tool_call_id }) => [role, tool_call_id]), ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((id) => ['tool', id]));
  const texts = answers.map(({ content }) => content);
  assert.equal(texts[0], 'slow');
  assert.equal(texts[1], '{"room":204,"mail":"[email 1]"}');
  assert.match(texts[2]!, /^Not allowed: The rule for wipe/);
  assert.match(texts[3]!, /^Not done: The arguments must be a JSON object\. Correct it/);
  assert.match(texts[4]!, /^Not done: There is no tool called open_vault\./);
  assert.match(texts[5]!, /^Not done: There is no tool called constructor\./);
  assert.equal(texts[6], 'Done.');
  assert.equal(texts[7], 'done');
  assert.match(texts[8]!, /There is no tool called/);
  assert.equal(wiped.got.length, 0);
  assert.deepEqual(sent.got, [{ input: 'free text' }]);
  assert.deepEqual(await answerToolCalls(run, undefined, tools), []);
});

test('OpenAI Responses: function calls are answered, other items are left alone', async () => {
  const { run, tools } = setUp();
  const output = [
    { type: 'reasoning', id: 'r1' },
    { type: 'function_call', call_id: 'c1', name: 'look_up', arguments: '{"room":1}' },
    { type: 'message', content: [] },
    { type: 'function_call', call_id: 'c2', name: 'wipe', arguments: '{}' },
  ];
  const answers = await answerFunctionCalls(run, output, tools);
  assert.deepEqual(answers.map(({ type, call_id }) => [type, call_id]), [['function_call_output', 'c1'], ['function_call_output', 'c2']]);
  assert.equal(answers[0]?.output, '{"room":1,"mail":"[email 1]"}');
  assert.match(answers[1]!.output, /^Not allowed/);
});

test('Anthropic: every tool use gets its result in the same order, and a call that did not happen is an error', async () => {
  const { run, tools } = setUp();
  const text = { type: 'text', text: 'I will look.' };
  const content = [text, use('a', 'slow', {}), use('b', 'look_up', { room: 204 }), use('c', 'wipe', {}), use('d', 'web_search', {}, 'server_tool_use'), use('e', 'nobody_knows', null)];
  const results = await answerToolUses(run, content, tools);
  assert.deepEqual(results.slice(0, 2), [
    { type: 'tool_result', tool_use_id: 'a', content: 'slow' },
    { type: 'tool_result', tool_use_id: 'b', content: '{"room":204,"mail":"[email 1]"}' },
  ]);
  assert.deepEqual(results.slice(2).map(({ tool_use_id, is_error }) => [tool_use_id, is_error]), [['c', true], ['e', true]]);
});

test('tools that are guarded already are not guarded twice, so the person is asked once', async () => {
  const { run, tools, requests, sent, entries } = setUp();
  const guarded = run.protect(tools);
  await answerToolCalls(run, [call('1', 'send', '{"to":"a"}')], guarded);
  await answerToolUses(run, [use('b', 'send', { to: 'b' })], guarded);
  assert.equal(requests.length, 2);
  assert.equal(sent.got.length, 2);
  assert.deepEqual(entries.slice(0, 4).map(({ event }) => event), ['asked', 'approved', 'started', 'ran']);
});

test('guarding the same tools twice changes nothing, so the person is still asked once', async () => {
  const { run, tools, requests, sent } = setUp();
  const twice = run.protect(run.protect(tools));
  await twice.send({ to: 'a' });
  const sdkTools = protectTools(run, protectTools(run, { send: { execute: tools.send } }));
  await sdkTools.send.execute({ to: 'b' });
  assert.equal(requests.length, 2);
  assert.equal(sent.got.length, 2);
});

test('tools that another run guards are an error, so two conversations never share one run by mistake', async () => {
  const { run, tools, sent } = setUp();
  const first = createGuard({ rules: { send: 'allow' } }).start();
  const guarded = first.protect(tools);
  await assert.rejects(answerToolCalls(run, [call('1', 'send', '{}')], guarded), /send is guarded by another run/);
  await assert.rejects(answerToolUses(run, [use('a', 'send', {})], guarded), /guarded by another run/);
  assert.equal(sent.got.length, 0);
});

test('OpenAI: arguments that a server sends as an object and not as text are read as well', async () => {
  const { run, tools } = setUp();
  const [answer] = await answerToolCalls(run, [{ id: '1', function: { name: 'look_up', arguments: { room: 7 } as unknown as string } }], tools);
  assert.equal(answer?.content, '{"room":7,"mail":"[email 1]"}');
});

test('a tool that returns { done: false } itself is no refusal', async () => {
  const run = createGuard({ rules: { todo: 'allow' } }).start();
  const [result] = await answerToolUses(run, [use('1', 'todo', {})], { todo: () => ({ done: false, message: 'Water the plants', id: 4 }) });
  assert.deepEqual(result, { type: 'tool_result', tool_use_id: '1', content: '{"done":false,"message":"Water the plants","id":4}' });
});

const options = { toolCallId: '1', messages: [] };

test('AI SDK: execute is guarded, everything else of a tool stays', async () => {
  const { run } = setUp();
  const got: unknown[] = [];
  const inputSchema = { some: 'schema' };
  const tools = protectTools(run, {
    look_up: { description: 'Looks up a room', inputSchema, execute: async (input: { room: number }, given: unknown) => { got.push(input, given); return { mail: EMAIL }; } },
    wipe: { inputSchema, execute: () => 'gone', toModelOutput: ({ output }: { output: string }) => ({ type: 'text', value: output.toUpperCase() }) },
  });
  assert.equal(tools.look_up.description, 'Looks up a room');
  assert.equal(tools.look_up.inputSchema, inputSchema);
  assert.deepEqual(await tools.look_up.execute({ room: 204 }, options), { mail: '[email 1]' });
  assert.deepEqual(got, [{ room: 204 }, options]);
  const refused = await tools.wipe.execute();
  assert.ok(isNotDone(refused));
  assert.match((tools.wipe.toModelOutput({ output: refused }) as { value: string }).value, /^Not allowed/);
  assert.deepEqual(tools.wipe.toModelOutput({ output: 'gone' }), { type: 'text', value: 'GONE' });
});

test('AI SDK: of a tool that reports step by step, only the checked end result comes out', async () => {
  const { run } = setUp();
  const { look_up } = protectTools(run, { look_up: { async *execute() { yield `Searching for ${EMAIL}`; yield `Found ${EMAIL}`; } } });
  assert.equal(await (look_up.execute as () => unknown)(), 'Found [email 1]');
});

test('AI SDK: a tool without execute cannot be guarded, so it is an error at the start', () => {
  const { run } = setUp();
  assert.throws(() => protectTools(run, { web_search: { description: 'Runs at the provider' } as { execute?: () => unknown } }), /web_search has no execute function/);
});

test('protect: tools without arguments work, and tools can use this', async () => {
  const { run } = setUp();
  const desk = {
    look_up(): string { return this.slow().toUpperCase(); },
    slow: () => 'fast',
  };
  const guarded = run.protect(desk);
  assert.equal(await guarded.look_up(), 'FAST');
  assert.equal(await guarded.slow(), 'fast');
});
