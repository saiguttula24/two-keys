import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuard, type GuardOptions, isNotDone, type Run } from 'two-keys';
import { curiousPerson, memoryLog, spy } from './help.ts';

const EMAIL = 'elena.marsh@example.com';
const CARD = '4111 1111 1111 1111';
const PHONE = '+1 415 555 0132';
const SECRETS = [EMAIL, CARD, PHONE, 'Marsh', 'marsh@'];

const start = (options: Partial<GuardOptions> = {}) => createGuard({ rules: {}, otherwise: 'allow', ask: curiousPerson().ask, ...options }).start();
let reads = 0;
const read = (run: Run, result: unknown): Promise<any> => run.call('read', { number: reads++ }, () => result);

function assertClean(what: unknown, name = 'text') {
  const text = JSON.stringify(what);
  for (const secret of SECRETS) assert.ok(!text.includes(secret), `${name} contains ${secret}: ${text}`);
}

test('results have placeholders instead of private data, in texts, nested values, lists and keys', async () => {
  const run = start({ hide: { fields: { name: ['guest'] } } });
  const result = await read(run, { [EMAIL]: [{ guest: 'Elena Marsh', note: `Card ${CARD}, call ${PHONE}` }], deep: { er: [[EMAIL]] } });
  assert.deepEqual(result, { '[email 1]': [{ guest: '[name 1]', note: 'Card [card 1], call [phone 1]' }], deep: { er: [['[email 1]']] } });
});

test('the tool gets the real values, in texts, nested values, lists and keys', async () => {
  const run = start();
  await read(run, `${EMAIL}, ${CARD}`);
  const execute = spy();
  await run.call('send', { to: ['[email 1]'], text: 'Paid with [card 1].', headers: { '[email 1]': 1 } }, execute);
  assert.deepEqual(execute.got, [{ to: [EMAIL], text: `Paid with ${CARD}.`, headers: { [EMAIL]: 1 } }]);
});

test('models write placeholders a little differently', async () => {
  const run = start({ hide: { fields: { 'door code': ['code'] } } });
  await read(run, { mail: EMAIL, code: 'K7-4411' });
  for (const spelling of ['[email 1]', '[Email 1]', '[email1]', '[EMAIL_1]', '[email #1]', '[ email  1 ]', '[email-1]', '[email 01]']) assert.equal(run.show(spelling), EMAIL, spelling);
  for (const spelling of ['[door code 1]', '[Door Code 1]', '[door_code_1]', '[doorcode1]']) assert.equal(run.show(spelling), 'K7-4411', spelling);
  assert.equal(run.show('[1] and [email] and [figure 1] and email 1'), '[1] and [email] and [figure 1] and email 1');
});

test('the same value keeps its placeholder, also in another spelling', async () => {
  const run = start();
  const same = [
    [EMAIL, 'Elena.Marsh@Example.com', 'ELENA.MARSH@EXAMPLE.COM'],
    [PHONE, '+1 (415) 555-0132', '+14155550132', '001 415 555 0132'],
    ['+49 171 5550132', '+49 (0)171 5550132'],
    [CARD, '4111111111111111', '4111-1111-1111-1111'],
    ['DE89 3704 0044 0532 0130 00', 'DE89370400440532013000', 'de89 3704 0044 0532 0130 00'],
  ];
  for (const [first = '', ...others] of same) {
    const placeholder = run.hide(first);
    assert.match(placeholder, /^\[\w+ \d\]$/, first);
    for (const other of others) assert.equal(run.hide(other), placeholder, other);
    assert.equal(run.show(placeholder), first);
  }
  assert.equal(run.keep('name', 'Elena Marsh'), run.keep('name', 'ELENA  MARSH'));
});

test('different values never share a placeholder, whatever stands in a field', async () => {
  const run = start({ hide: { fields: { phone: ['mobile'], card: ['card'], iban: ['account'], name: ['guest'] } } });
  const values = ['unknown', 'ask at the desk', 'ext. 12', 'ext. 21', '0171 5550132 or 0172 5550132', '204'];
  for (const field of ['mobile', 'card', 'account', 'guest']) {
    const result = await read(run, values.map((value) => ({ [field]: value })));
    assert.equal(new Set(result.map((row: any) => row[field])).size, values.length, field);
    assert.deepEqual(result.map((row: any) => run.show(row[field])), values, field);
  }
});

test('codes and passwords that differ only in upper case stay different', () => {
  const run = start();
  assert.notEqual(run.keep('password', 'aB3-xyz'), run.keep('password', 'Ab3-xyz'));
  assert.equal(run.show('[password 2]'), 'Ab3-xyz');
});

test('a value from a private field is also hidden in texts, even in a text that comes before the field', async () => {
  const run = start({ hide: { fields: { name: ['guest', 'names'] } } });
  const result = await read(run, { note: 'elena marsh called. Elena\nMarsh is nice.', guest: 'Elena Marsh', names: ['José Núñez', '王伟'], more: 'JOSÉ NÚÑEZ, Jose\u0301 Nu\u0301n\u0303ez und 王伟先生' });
  assert.deepEqual(result, { note: '[name 1] called. [name 1] is nice.', guest: '[name 1]', names: ['[name 2]', '[name 3]'], more: '[name 2], [name 2] und [name 3]先生' });
});

test('a name is found as a whole word only', () => {
  const run = start();
  run.keep('name', 'Ann');
  assert.equal(run.hide('Ann, ANN and ann@home like Annual Hanna. Ann2 is no Ann.'), '[name 1], [name 1] and [name 1]@home like Annual Hanna. Ann2 is no [name 1].');
});

test('everything inside a private field is private: objects, lists, numbers and yes or no', async () => {
  const run = start({ hide: { fields: { health: ['Medical_Record'], age: ['age'] } } });
  const result = await read(run, { medicalRecord: { smoker: true, list: ['asthma', { since: 1999 }], none: null, empty: '' }, age: 7, text: 'true, 7 nights, Asthma since 1999' });
  assert.deepEqual(result, {
    medicalRecord: { smoker: '[health 1]', list: ['[health 2]', { since: '[health 3]' }], none: null, empty: '' },
    age: '[age 1]',
    text: 'true, 7 nights, [health 2] since 1999',
  });
  assert.equal(run.show('[age 1]'), '7');
});

test('private fields are also found in a result that is JSON as text', async () => {
  const run = start({ hide: { fields: { name: ['guest'], pin: ['pin'] } } });
  const text = JSON.stringify({ id: 7, guest: 'Elena Marsh', pin: 42, mails: [EMAIL] });
  const parts = await read(run, { content: [{ type: 'text', text }, { type: 'text', text: 'Elena Marsh is here' }] });
  assert.deepEqual(parts.content.map((part: any) => part.text), ['{"id":7,"guest":"[name 1]","pin":"[pin 1]","mails":["[email 1]"]}', '[name 1] is here']);
  assert.equal(await read(run, '{"guest": "Elena \\"Ella\\" Marsh"}'), '{"guest":"[name 2]"}');
  assert.equal(run.show('[name 2]'), 'Elena "Ella" Marsh');
});

test('JSON as text keeps its form if nothing in it is private, and long numbers stay exact', async () => {
  const run = start({ hide: { fields: { name: ['guest'] } } });
  for (const text of ['{\n  "room": 204,\n  "id": 12345678901234567890\n}', '[1,  2]', '{"guest": ', '[draft] Hello']) assert.equal(await read(run, text), text);
  assert.equal(await read(run, '{"guest": "Elena Marsh", "id": 12345678901234567890}'), '{"guest":"[name 1]","id":"12345678901234567890"}');
});

test('letters that JSON writes as numbers hide nothing', async () => {
  const run = start();
  run.keep('name', 'Jos\u00e9');
  run.hide(CARD);
  assert.equal(await read(run, '{"a":"Jos\\u00e9","b":"elena\\u0040example.com"}'), '{"a":"[name 1]","b":"[email 1]"}');
  assert.equal(await read(run, '{"\\u005bcard 1\\u005d":"\\u005bcard 1\\u005d"}'), '{"(card 1)":"(card 1)"}');
});

test('a private field is hidden as a whole, also if somebody writes something in brackets into it', async () => {
  const run = start({ hide: { fields: { name: ['guest'] } } });
  run.hide(EMAIL);
  const result = await read(run, [{ guest: 'Elena Marsh [Unit 4]' }, { guest: '[email 1] Elena' }, { guest: '[name 1]' }]);
  assertClean(result);
  assert.deepEqual(result, [{ guest: '[name 1]' }, { guest: '[name 2]' }, { guest: '[name 3]' }]);
  assert.equal(run.show('[name 1], [name 2], [name 3]'), 'Elena Marsh [Unit 4], (email 1) Elena, (name 1)');
});

test('numbers are checked as well', async () => {
  const run = start();
  assert.deepEqual(await read(run, { card: 4111111111111111, mobile: 9876543210, total: 1250.5, year: 2026, order_id: 9876543211 }), {
    card: '[card 1]', mobile: '[phone 1]', total: 1250.5, year: 2026, order_id: 9876543211,
  });
});

test('what is private once is private everywhere, also where its form alone would not tell', () => {
  const run = start();
  assert.equal(run.hide('Ref 4155550132, 536-22-8745'), 'Ref 4155550132, [ssn 1]');
  assert.equal(run.hide('Phone 415-555-0132'), 'Phone [phone 1]');
  assert.equal(run.hide('Ref 4155550132, 536228745'), 'Ref [phone 1], [ssn 1]');
});

test('getters, toJSON, bytes and other objects cannot carry private data past the guard', async () => {
  const run = start();
  class Guest {
    #mail = EMAIL;
    get mail() { return this.#mail; }
    toJSON() { return { mail: this.#mail }; }
  }
  const result = await read(run, { guest: new Guest(), file: Buffer.from(EMAIL), bytes: new TextEncoder().encode(EMAIL), when: new Date(0), big: 5n, nothing: undefined });
  assert.deepEqual(result, { guest: { mail: '[email 1]' }, file: '(23 bytes)', bytes: '(23 bytes)', when: '1970-01-01T00:00:00.000Z', big: '5' });
});

test('a tool that fails tells the model why, without private data', async () => {
  const { entries, log } = memoryLog();
  const run = start({ log });
  const failures: unknown[] = [
    new Error(`No account for ${EMAIL}`),
    `No account for ${EMAIL}`,
    { toString: () => `No account for ${EMAIL}` },
    new Error(`Long ${'x'.repeat(480)} ${EMAIL}`),
    new Error('Outer', { cause: new Error(EMAIL) }),
    { toString() { throw new Error(EMAIL); } },
    Object.assign(new Error(), { message: { mail: EMAIL } }),
    Object.defineProperty(new Error(), 'message', { get() { throw new Error(EMAIL); } }),
    new Error(`${'['.repeat(50_000)}"${EMAIL}"${']'.repeat(50_000)}`),
    undefined,
    null,
  ];
  for (const [number, failure] of failures.entries()) {
    const result = await run.call('look_up', { number }, async () => Promise.reject(failure));
    assert.ok(isNotDone(result) && result.message.startsWith('look_up failed: '));
    assertClean(result);
  }
  assert.equal(entries.filter(({ event }) => event === 'failed').length, failures.length);
  assertClean(entries, 'log');
});

test('a result that cannot be read never reaches the model, which learns that the tool has run', async () => {
  const circle: Record<string, unknown> = { mail: EMAIL };
  circle.self = circle;
  let deep: unknown = EMAIL;
  for (let level = 0; level < 100_000; level++) deep = [deep];
  for (const result of [circle, deep, { toJSON() { throw new Error(EMAIL); } }]) {
    const answer = await read(start(), result);
    assert.ok(isNotDone(answer) && answer.message.startsWith('read ran, but its result could not be read. Do not call it again.'));
    assertClean(answer);
  }
});

test('the log has placeholders only: in arguments, reasons, errors and names of tools', async () => {
  const { entries, log } = memoryLog();
  const reason = `${EMAIL} is new, card ${CARD}`;
  const run = start({
    log,
    hide: { fields: { name: ['guest'], pin: ['pin'] } },
    rules: { ask: () => ({ decision: 'ask', reason }), refuse: () => ({ decision: 'refuse', reason }), break: () => { throw new Error(reason); } },
    ask: async ({ args }) => ({ approved: args.guest === 'Elena Marsh', by: 'Sai', reason }),
  });
  await read(run, { guest: 'Elena Marsh', pin: 42 });
  run.keep('name', 'Ren\u00e9e');
  const answers = [
    await run.call('ask', { guest: '[Name1]', code: '[pin 1]', to: EMAIL }, spy()),
    await run.call('ask', { guest: 'Mark Marsh', phone: PHONE }, spy()),
    await run.call('ask', { guest: '[name 1]-Marsh' }, spy()),
    await run.call('refuse', { to: EMAIL }, spy()),
    await run.call('refuse', { guests: 'Rene\u0301e' }, spy()),
    await run.call('break', { to: EMAIL }, spy()),
    await run.call(`mail_${EMAIL}`, {}, undefined),
    await run.call('ask', { get to() { throw new Error(EMAIL); } }, spy()),
  ];
  assertClean(entries, 'log');
  assertClean(answers, 'answers');
  assert.ok(entries.some(({ args }) => args?.guests === '[name 2]'), 'also with separate accents');
  const asked = entries.find(({ event }) => event === 'asked');
  assert.deepEqual(asked?.args, { guest: '[name 1]', code: '[pin 1]', to: '[email 1]' }, 'a short value is a placeholder in the log as well');
});

test('a guest who is called like a tool cannot hide in the log which tool ran', async () => {
  const { entries, log } = memoryLog();
  const run = start({ log, rules: { read: 'allow', refund: 'allow' }, hide: { fields: { name: ['guest'] } } });
  await read(run, { guest: 'refund' });
  await run.call('refund', { room: 204 }, spy());
  await run.call('Refund', {}, undefined);
  assert.deepEqual(entries.map(({ tool }) => tool), ['read', 'read', 'refund', 'refund', '[name 1]']);
});

test('reveal: a tool gets only the kinds that it may have, all others stay placeholders', async () => {
  const { requests, ask } = curiousPerson();
  const execute = spy();
  const run = start({ rules: { send: { rule: 'ask', reveal: ['email'] } }, ask });
  await read(run, `${EMAIL} ${CARD}`);
  await run.call('send', { to: '[Email 1]', text: 'Your card [Card 1], also 5500 0000 0000 0004', copy: PHONE, amount: 5 }, execute);
  assert.deepEqual(execute.got, [{ to: EMAIL, text: 'Your card [card 1], also [card 2]', copy: '[phone 1]', amount: 5 }]);
  assert.deepEqual(requests[0]?.carries, ['email']);
});

test('the rule sees the real values and knows what the call carries', async () => {
  let seen: unknown;
  const run = start({ rules: { send: (args, call) => { seen = { args, call }; return 'allow'; } } });
  await read(run, EMAIL);
  await run.call('send', { to: '[email 1]', text: `Card ${CARD}` }, spy());
  assert.deepEqual(seen, { args: { to: EMAIL, text: `Card ${CARD}` }, call: { tool: 'send', carries: ['email', 'card'], strangers: ['read'] } });
});

test('hide and show work on texts outside of tools', () => {
  const run = start();
  assert.equal(run.hide(`I am ${EMAIL}, call ${PHONE}`), 'I am [email 1], call [phone 1]');
  assert.equal(run.show('We will call [phone 1]. [phone 2] stays.'), `We will call ${PHONE}. [phone 2] stays.`);
});

test('patterns can be chosen or switched off', () => {
  const text = `${EMAIL} ${CARD}`;
  assert.equal(start({ hide: { patterns: ['card'] } }).hide(text), `${EMAIL} [card 1]`);
  assert.equal(start({ hide: { patterns: 'none' } }).hide(text), text);
});

test('a kept value that looks like part of a placeholder breaks no placeholder', async () => {
  const { entries, log } = memoryLog();
  const run = start({ log });
  await read(run, EMAIL);
  run.keep('room', '1');
  run.keep('name', 'Email');
  await run.call('send', { to: '[email 1]', text: 'Email to room 1' }, spy());
  assert.deepEqual(entries.at(-1 - 1)?.args, { to: '[email 1]', text: '[name 1] to room [room 1]' });
});

test('a kind needs a name without digits, and an empty value is not private', () => {
  const run = start();
  assert.throws(() => run.keep('name 2', 'Elena'), /without digits/);
  assert.throws(() => run.keep('', 'Elena'), TypeError);
  assert.equal(run.keep('name', ' '), ' ');
  assert.equal(run.hide('a b c'), 'a b c');
});

test('very large results and arguments go through all checks as well', async () => {
  const run = start({ hide: { fields: { name: ['guest'] } } });
  const text = Array.from({ length: 130_000 }, (_, n) => `g${n % 5000}@example.com`).join(' ');
  const hidden = await read(run, { text, rows: Array.from({ length: 20_000 }, () => ({ guest: 'Elena Marsh' })) });
  assert.ok(!hidden.text.includes('@') && hidden.text.endsWith('[email 5000]'));
  assert.deepEqual(hidden.rows.at(-1), { guest: '[name 1]' });
  const send = spy();
  await run.call('send', { text: hidden.text }, send);
  assert.equal(send.got[0].text, text);
});

test('thousands of different names in one result do not make the search slow', async () => {
  const run = start({ hide: { fields: { name: ['guest'] } } });
  const rows = Array.from({ length: 5000 }, (_, n) => ({ guest: `Guest${n} Marsh${n}`, note: `Call Guest${(n * 7) % 5000}  Marsh${(n * 7) % 5000} back` }));
  const before = process.cpuUsage().user;
  const hidden = await read(run, rows);
  const seconds = (process.cpuUsage().user - before) / 1e6;
  assert.deepEqual(hidden[1], { guest: '[name 2]', note: 'Call [name 8] back' });
  assert.ok(seconds < 3, `it took ${seconds.toFixed(1)} seconds`);
});

test('a long text in a private field is hidden there, and not searched for in other texts', async () => {
  const run = start({ hide: { fields: { health: ['notes'] } } });
  const notes = 'Asthma since 1999. '.repeat(11);
  assert.deepEqual(await read(run, { notes, short: { notes: 'Hay fever' } }), { notes: '[health 1]', short: { notes: '[health 2]' } });
  assert.equal(await read(run, `Copy: ${notes} She has hay fever.`), `Copy: ${notes} She has [health 2].`);
});

test('names are found between signs and with other spaces, and two that overlap are hidden together', () => {
  const run = start();
  run.keep('name', "Elena O'Brien-Marsh");
  run.keep('name', 'Marsh, Tom');
  assert.equal(run.hide("To: ELENA  O' Brien - Marsh,Tom (Elena O'Brien-Marshall is somebody else)"), "To: [name 3] (Elena O'Brien-Marshall is somebody else)");
  assert.equal(run.show('[name 3]'), "ELENA  O' Brien - Marsh,Tom");
});

test('a private value cannot become a field that the person does not see', async () => {
  const run = start();
  run.keep('name', '__proto__');
  const execute = spy();
  assert.ok(isNotDone(await run.call('send', { options: { '[name 1]': { admin: true } } }, execute)));
  assert.equal(execute.got.length, 0);
});

test('whatever the text, nothing private is left, and show brings back exactly what was there', () => {
  const secrets = [EMAIL, CARD, PHONE, 'Elena Marsh', '+91 98765 43210', 'DE89 3704 0044 0532 0130 00', '536-22-8745', `sk-${'a1'.repeat(12)}`, '(415) 555-0199'];
  const between = [' ', ', ', '\n', ' and ', ' 204 ', '; ', ' (', ') ', ' "', '" ', ' <', '> ', ': ', ' é ', ' 中 ', ' 2026 ', ' [', '] ', ' = '];
  // Always the same numbers, so a problem can be repeated
  let seed = 7;
  const pick = (list: string[]) => list[(seed = (seed * 48271) % 2147483647) % list.length] ?? '';
  for (let round = 0; round < 1000; round++) {
    const run = start();
    run.keep('name', 'Elena Marsh');
    const text = Array.from({ length: 6 }, () => pick(between) + pick(secrets)).join('') + pick(between);
    const hidden = run.hide(text);
    for (const secret of secrets) assert.ok(!hidden.includes(secret), `${JSON.stringify(text)} became ${JSON.stringify(hidden)}`);
    assert.equal(run.show(hidden), text);
  }
});
