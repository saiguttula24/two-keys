import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGuard } from 'two-keys';

const hide = (text: string) => createGuard({ rules: {} }).start().hide(text);

/** Every text has the private value between « and » */
function assertHidden(kind: string, texts: string[]) {
  for (const text of texts) {
    const hidden = hide(text.replace(/[«»]/g, ''));
    assert.equal(hidden.replace(/\[(\w+) \d+\]/g, '[$1]'), text.replace(/«[^»]*»/g, `[${kind}]`));
  }
}

function assertUntouched(texts: string[]) {
  for (const text of texts) assert.equal(hide(text), text);
}

test('emails', () => {
  assertHidden('email', [
    'Write to «elena.marsh+hotel@mail.example.co.uk».',
    '<«elena@example.com»>, "«o\'neil@example.org»"; «a_b-c@xn--bcher-kva.example»',
    'mailto:«elena@example.com»?subject=Hi',
    'https://example.com/unsubscribe?who=«elena%40example.com»&x=1',
    '«jürgen@müller.example»',
    `«${'x'.repeat(200)}@example.com»`,
  ]);
  assertUntouched(['@elena on the web', 'npm i two-keys@0.1.0', 'elena@home', 'a @ b.com']);
});

test('phone numbers in international form', () => {
  assertHidden('phone', [
    'Call «+1 415 555 0132» or «+1-415-555-0133».',
    '«+1 (415) 555-0132» 2026',
    '«+14155550132»,«+447700900123»;«+44 7700 900123»',
    '«+49 (0)171 5550132» and «0049 30 5550132»',
    '«+91 98765 43210» «+91-9876543210»',
    '«+33 6 12 34 56 78», «+61 491 570 156», «+86 138 0013 8000», «+971 50 123 4567»',
    'tel:«+14155550132»', '«+49 171 5550132» 2 times', '«+91 98765 43210» 2', '«+1 415 555 0132» 4155',
  ]);
});

test('phone numbers as people write them at home', () => {
  assertHidden('phone', [
    '«(415) 555-0132», «415-555-0132», «415.555.0132», «1-800-555-0199», «415 555 0132»',
    'Room 204 «415-555-0132» 12 people',
    '«07700 900123», «020 7946 0958», «(020) 7946 0958», «07700900123»',
    '«030 5550132», «0171/5550132», «0171 5550132» 2026', '«030 5550132» 2 people', '(«030 5550132»), «(030) 555013», «(0171) 5550132»', '(«06 12 34 56 78») «06 12 34 56 78»',
    '«06 12 34 56 78», «06.12.34.56.78»',
    '«98765 43210», «98765-43210», «9876543210», «098765 43210», «919876543210»',
    'Phone: «4155550132»', 'Tel. «612 345 678»', 'call me at «555-0132»', 'WhatsApp «12 34 56 78»', 'phone («612 345 678»)', 'phone «(612) 345 678»',
  ]);
});

test('years, prices, order numbers, dates and codes are no phone numbers', () => {
  assertUntouched([
    '2019 2020 2021 2022', '1999-2026', '$1,250.00', '1 250 000 EUR', '65000-75000 a year', '1.234.567,89',
    'Order 4500123456', 'order no. 9876543210', 'Booking #9876543210', 'invoice number: 0712345678', 'HTL-9876543210', 'INV/2026/0712345678',
    '2026-12-27 10:30', '27.12.2026 14:30', '01.02.2026 1030', '05/27/2026 1030', '01-02-2026 10:30:00', '2026-12-27T19:26:00.000Z', '20261227', '1766860000', '1766860000000',
    '192.168.100.200', '10.0.0.1', 'v1.22.333', '3.14159265358979', '0.9876543210', 'room 204, floor 2', '550e8400-e29b-41d4-a716-446655440000',
    '40.7127753, -74.0059728',
  ]);
});

test('cards', () => {
  assertHidden('card', [
    'Card «4111 1111 1111 1111» 12/27 123', '«4111-1111-1111-1111»', '«4111111111111111»', '«5500 0000 0000 0004»', '«2221 0000 0000 0009»',
    '«3782 822463 10005»', '«3782 8224 6310 005»', '«371449635398431»', '«3056 930902 5904»', '«6011 1111 1111 1117»', '«3530 1113 3330 0000»', '«6011000990139424»',
    '2044 «4111 1111 1111 1111» 99', '4500 «4111 1111 1111 1111»', '«4111 1111 1111 1111» 204', '4 «4111 1111 1111 1111» 2 9999', '«6205 5000 0000 0000 004»', '«6205500000000000004»',
  ]);
  assertUntouched(['43210 2026-12-27 0049', '4111 1111 1111 1112', '1234 5678 9012 3456', '4111 1111 1111']);
});

test('bank accounts', () => {
  assertHidden('iban', [
    'IBAN «DE89 3704 0044 0532 0130 00» BIC COBADEFF', '«GB29 NWBK 6016 1331 9268 19» and', '«gb29nwbk60161331926819»', '«FR14 2004 1010 0505 0001 3M02 606».',
    '«NL91 ABNA 0417 1643 00», «BE68 5390 0754 7034» from', '«NO93 8601 1117 947», «MT84 MALT 0110 0001 2345 MTLC AST0 01S»',
  ]);
  assertUntouched(['GB30 NWBK 6016 1331 9268 19', 'XX29 NWBK 6016 1331 9268 19']);
});

test('two numbers next to each other are not mixed', () => {
  const hidden = hide('BE68 5390 0754 7034) 0049 171 5550132');
  assert.equal(hidden, '[iban 1]) [phone 1]');
});

test('numbers of people: United States and India', () => {
  assertHidden('ssn', ['SSN «536-22-8745»', '«536 22 8745»', 'social security number «536228745»']);
  assertUntouched(['536228745', '000-22-8745', '666-22-8745', '900-22-8745', '536-00-8745', '536-22-0000']);
  assertHidden('aadhaar', ['Aadhaar «2341 2341 2346»', '«234123412346»', '«2341-2341-2346»']);
  assertUntouched(['2341 2341 2347', '1341 2341 2346']);
  assertHidden('pan', ['PAN «ABCPE1234F»', '«abcpe1234f».']);
  assertUntouched(['ABCXE1234F', 'ABCPE12345', 'XABCPE1234F']);
});

test('secrets', () => {
  const token = 'aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7';
  const examples = [
    `sk-${token}`, `sk-ant-api03-${token}`, `sk-proj-${token}`, `sk_live_${token}`, `ghp_${token}`, `github_pat_${token}`, `glpat-${token}`,
    'AKIAIOSFODNN7EXAMPLE', `AIza${token}`, `xoxb-12345-${token}`, `gsk_${token}`, `hf_${token}`, `npm_${token}`, `SG.${token}.${token}`,
    `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.${token}`, 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxMjM0In0.',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----', '-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQ\n-----END PGP PRIVATE KEY BLOCK-----',
  ];
  assertHidden('secret', examples.flatMap((secret) => [`key=«${secret}» ok`, `"«${secret}»"`]));
  assertHidden('secret', [`Authorization: Bearer «${token}»`, `bearer «${token}==»`, 'cut off: «-----BEGIN PRIVATE KEY-----\nMIIE\n»']);
  assertUntouched(['the bearer of responsibilities', 'task-force-of-the-whole-company', 'sk-short', '-----BEGIN PUBLIC KEY-----']);
});

const LENGTH = 100_000;
const HOSTILE = [
  'a', '1', '1 ', '4 ', '4-', '9', '0', '01 ', '(0', '-', '.', 'a.', '@', 'a@', 'a@a.', '%40', 'a%40a.', '+', '+1 ', '中', '👍', '\u200b', ' ', '\n', '  a',
  '4111 1111 1111 1112 ', 'DE89 3704 0044 0532 0130 01 ', '2341 2341 2347 ', '06 12 34 56 78 9 ', '415-555-', 'call 1', 'phone 1 2 3 4 5 6 7 8 9 ',
  '-----BEGIN PRIVATE KEY-----', '-----BEGIN PRIVATE KEY----------END ', 'eyJ', 'eyJaaaaaaaa.', 'eyJaaaaaaaa_', 'sk-', 'bearer ', 'bearer aaaaaaaaaaaaaaaa ', 'SG.aaaaaaaaaaaaaaaa.',
  '[', '[a', '[a ', '[ ', '[email ', '[email 1', '[email 1] ', '[-', '[c\u200b', 'Elena ', 'Elena Marsh ', 'elena  ',
];

test('no text of 100 kB takes 50 ms to check', () => {
  const run = createGuard({ rules: {} }).start();
  run.keep('name', 'Elena Marsh');
  run.keep('name', 'Elena Elena Elena');
  for (const part of HOSTILE) {
    const text = part.repeat(LENGTH / part.length);
    // Processor time and several tries: this is about the text, not about what else the computer does
    let best = Infinity;
    for (let attempt = 0; attempt < 25 && best >= 50; attempt++) {
      const before = process.cpuUsage().user;
      run.show(run.hide(text));
      best = Math.min(best, (process.cpuUsage().user - before) / 1000);
    }
    assert.ok(best < 50, `${JSON.stringify(part)} took ${Math.round(best)} ms`);
  }
});
