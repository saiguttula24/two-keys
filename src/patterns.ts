import type { PrivateKind } from './types.ts';

/** How one kind of private data looks. The patterns are written so that no text can make the search slow. A test tries it. */
export interface Form {
  kind: PrivateKind;
  pattern: RegExp;
  /** Checks the find itself, for example its check digits */
  fits?: (found: string) => boolean;
  /** Decides with the text in front of the find, at most 40 characters. Not asked for a value that is private already. */
  expected?: (before: string, found: string) => boolean;
}

export interface Span {
  kind: PrivateKind;
  start: number;
  end: number;
}

const SPACE = ' \\u00a0\\u2009\\u202f';
const DASH = '\\-\\u2010-\\u2015';
/** What people write between the digits of a phone number, once: "-", ") ", " (", " - " */
const GAP = `(?:[${SPACE}${DASH}./]|\\)[${SPACE}${DASH}]?|[${SPACE}]?\\(|[${SPACE}][${DASH}][${SPACE}])?`;
/** Not in the middle of a word, a number, a date or a code such as HTL-0712345678 */
const ALONE = '(?<![\\p{L}\\p{N}_]|[\\p{L}\\p{N}][-/]|\\d\\.)';
const SEPARATOR = `[${SPACE}${DASH}.]`;

/** Each ends with two digits in a row, so that "+49 171 5550132 2 times" does not take the 2 */
const PHONE = [
  `\\+(?:1|91)(?:${GAP}\\d){10}`,
  `(?:\\+|00)[1-9](?:${GAP}\\d){6,11}\\d`,
  // United States and Canada: (415) 555-0132, 1-415-555-0132
  `(?:1${SEPARATOR})?(?:\\([2-9]\\d{2}\\)[${SPACE}]?|[2-9]\\d{2}${SEPARATOR})[2-9]\\d{2}${SEPARATOR}\\d{4}`,
  // With a leading zero: 06 12 34 56 78, 07700 900123, (030) 123456
  `0[1-9](?:${SEPARATOR}\\d{2}){4}`,
  `0[1-9](?:${GAP}\\d){6,9}\\d`,
  `\\(0[1-9]\\d{0,4}\\)[${SPACE}]?\\d(?:${GAP}\\d){3,8}\\d`,
  // India: 98765 43210. Not 65000-75000, which is a range.
  `(?!\\d{3}00[${SPACE}${DASH}]?\\d{3}00(?!\\d))(?:91[${SPACE}${DASH}]?)?[6-9]\\d{4}[${SPACE}${DASH}]?\\d{5}`,
].join('|');
const USUAL_PHONE = new RegExp(PHONE);

const DATE = /^\(?(?:\d{1,2}[./-]\d{1,2}[./-](?:(?:19|20)\d{2}(?!\d)|\d{2}(?![./-]?\d))|(?:19|20)\d{2}[./-]\d{1,2}[./-]\d{1,2})/;
const AFTER_PHONE_WORD = /(?:phone|mobile|whatsapp|contact|(?<![a-z])(?:tel|cell|call|fax|sms|handy))[^\d\n]{0,20}$/i;
const AFTER_ORDER_WORD = /(?:order|invoice|booking|reservation|ticket|tracking|customer|item|#|(?<![a-z])(?:ref|id))\W{0,3}(?:(?:number|no|nr|id|code)\W{0,3})?$/i;
const AFTER_SSN_WORD = /(?:ssn|social security)[^\d\n]{0,20}$/i;

const onlyDigits = (text: string) => text.replace(/\D/g, '');
const hasGaps = (text: string) => /\D/.test(text);

/** Every IBAN has the length of its country, from the official registry */
const IBAN_LENGTHS =
  'AD24AE23AL28AT20AZ28BA20BE16BG22BH22BI27BR29BY28CH21CR22CY28CZ24DE22DJ27DK18DO28EE20EG29ES24FI18FK18FO18FR27GB22GE22' +
  'GI23GL18GR27GT28HN28HR21HU28IE22IL23IQ23IS26IT27JO30KW30KZ20LB28LC32LI21LT20LU20LV21LY25MC27MD24ME22MK19MN20MR27MT31' +
  'MU30NI28NL18NO15OM23PK24PL28PS29PT25QA29RO24RS22RU33SA24SC31SD18SE24SI19SK24SM27SO23ST25SV28TL23TN24TR26UA29VA22VG24XK20YE30';
const IBAN = (IBAN_LENGTHS.match(/.{4}/g) ?? [])
  .map((entry) => `${entry.slice(0, 2)}\\d{2}(?:[${SPACE}-]?[A-Z0-9]){${Number(entry.slice(2)) - 4}}`)
  .join('|');

const SECRETS = [
  'sk-[\\w-]{16,}', // OpenAI, Anthropic and many others
  '(?:sk|rk)_(?:live|test)_\\w{10,}|whsec_[\\w+/=]{16,}', // Stripe
  'gh[opsur]_\\w{20,}|github_pat_\\w{20,}|glpat-[\\w-]{16,}', // GitHub, GitLab
  '(?:AKIA|ASIA)[A-Z0-9]{16}', // Amazon
  'AIza[\\w-]{30,}|ya29\\.[\\w-]{16,}|GOCSPX-[\\w-]{16,}', // Google
  'xox[a-z]-[\\w-]{10,}|xapp-[\\w-]{10,}', // Slack
  'gsk_\\w{20,}|hf_\\w{20,}|npm_\\w{20,}|dop_v1_\\w{20,}|shp[a-z]{2}_\\w{20,}', // Groq, Hugging Face, npm, DigitalOcean, Shopify
  'SG\\.[\\w-]{16,}\\.[\\w-]{16,}', // SendGrid
  'eyJ[\\w-]{8,}\\.[\\w-]{8,}\\.[\\w-]*', // JSON Web Token
].join('|');

/** A card number: how its first four digits look, and how long the groups after them are */
const card = (first: string, ...groups: number[]): Form => ({
  kind: 'card',
  pattern: new RegExp(`(?<!\\d)${first}(${SEPARATOR}?)${groups.map((length) => `\\d{${length}}`).join('\\1')}(?!\\d)`, 'g'),
  fits: passesLuhn,
});

export const FORMS: readonly Form[] = [
  {
    kind: 'secret',
    // A key without its end is hidden up to the end of the text
    pattern: /-----BEGIN [A-Z0-9 ]{0,30}PRIVATE KEY(?: BLOCK)?-----(?:[^]*?-----END [A-Z0-9 ]{0,30}PRIVATE KEY(?: BLOCK)?-----|[^]*)/g,
  },
  { kind: 'secret', pattern: new RegExp(`(?<![\\w-])(?:${SECRETS})`, 'g') },
  { kind: 'secret', pattern: /(?<=\bbearer[ :]{1,3})[\w.~+/=-]{16,}/gi, fits: (found) => /\d/.test(found) },
  {
    kind: 'email',
    // Begins only at the start of a word. Beginning at every letter of it would be slow.
    pattern: /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+(?:@|%40)(?:[\p{L}\p{N}-]{1,63}\.){1,8}(?:xn--[a-z0-9-]{2,59}|\p{L}{2,24})/giu,
  },
  { kind: 'iban', pattern: new RegExp(`(?<![A-Z0-9])(?:${IBAN})(?![A-Z0-9])`, 'gi'), fits: isIban },
  card('(?:[4-6]\\d|2[2-7]|35|8[12])\\d\\d', 4, 4, 4),
  card('[4-6]\\d{3}', 4, 4, 4, 3),
  card('3[47]\\d\\d', 6, 5),
  card('3[47]\\d\\d', 4, 4, 3),
  card('3[0689]\\d\\d', 6, 4),
  {
    kind: 'ssn',
    pattern: /(?<![\d-])(?!000|666|9)\d{3}([ -]?)(?!00)\d{2}\1(?!0000)\d{4}(?![\d-])/g,
    expected: (before, found) => hasGaps(found) || AFTER_SSN_WORD.test(before),
  },
  { kind: 'aadhaar', pattern: /(?<!\d)[2-9]\d{3}([ -]?)\d{4}\1\d{4}(?!\d)/g, fits: (found) => passesVerhoeff(onlyDigits(found)) },
  { kind: 'pan', pattern: /(?<![A-Z0-9])[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z](?![A-Z0-9])/gi },
  {
    kind: 'phone',
    pattern: new RegExp(`${ALONE}(?:${PHONE})(?!\\d)`, 'gu'),
    fits: (found) => !DATE.test(found),
    expected: (before, found) => hasGaps(found) || AFTER_PHONE_WORD.test(before) || !AFTER_ORDER_WORD.test(before),
  },
  {
    // Any other number, if the text says that it is a phone number
    kind: 'phone',
    pattern: new RegExp(`(?:(?<!\\d)\\d{6,13}|(?<!\\d${GAP})(?:\\(\\d{1,5}\\)[${SPACE}]?)?\\d(?:${GAP}\\d){4,11}\\d)(?!\\d)`, 'g'),
    fits: (found) => !DATE.test(found) && !USUAL_PHONE.test(found),
    expected: (before) => AFTER_PHONE_WORD.test(before),
  },
];

/**
 * `field` is the name of the field that holds the text. It helps to tell a phone number from an order number.
 * `isKnown` tells whether a value is private already. Then it is found without any help from the words around it.
 */
export function findByForm(text: string, forms: readonly Form[], field: string, isKnown: (kind: PrivateKind, value: string) => boolean): Span[] {
  let spans: Span[] = [];
  const name = field && `${field.replace(/([a-z])([A-Z])/g, '$1 $2')}: `;
  let rest = text;
  for (const form of forms) {
    const before = (start: number) => (start < 40 ? name + rest.slice(0, start) : rest.slice(start - 40, start));
    const isReal = (found: string, start: number) =>
      (!form.fits || form.fits(found)) && (!form.expected || form.expected(before(start), found) || isKnown(form.kind, found));
    const found = findAll(rest, form, isReal);
    spans = spans.concat(found);
    // The end of a bank account and the beginning of the next number must not look like a phone number
    if (found.length > 0) rest = blankOut(rest, found);
  }
  return spans;
}

function findAll(text: string, { kind, pattern }: Form, isReal: (found: string, start: number) => boolean): Span[] {
  const spans: Span[] = [];
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const { 0: found, index: start } = match;
    if (isReal(found, start)) spans.push({ kind, start, end: start + found.length });
    else pattern.lastIndex = start + 1;
  }
  return spans;
}

function blankOut(text: string, spans: Span[]): string {
  let blanked = '';
  let position = 0;
  for (const { start, end } of spans) {
    blanked += text.slice(position, start) + '\0'.repeat(end - start);
    position = end;
  }
  return blanked + text.slice(position);
}

/** Joins finds that overlap. The longest one names the kind, and nothing of the others stays visible. */
export function joinSpans(spans: Span[]): Span[] {
  const joined: Span[] = [];
  for (const span of spans.toSorted((a, b) => a.start - b.start || b.end - a.end)) {
    const last = joined.at(-1);
    if (!last || span.start >= last.end) {
      joined.push({ ...span });
      continue;
    }
    if (span.end - span.start > last.end - last.start) last.kind = span.kind;
    last.end = Math.max(last.end, span.end);
  }
  return joined;
}

/** Two spellings of the same value have the same standard form */
export function standardForm(kind: PrivateKind, value: string): string {
  const isNumber = !/\p{L}/u.test(value);
  if (kind === 'phone' && isNumber) return onlyDigits(value.replace('(0)', '')).replace(/^00/, '');
  if (['card', 'ssn', 'aadhaar'].includes(kind) && isNumber) return onlyDigits(value);
  if (kind === 'iban') return value.replace(/[\s-]/g, '').toUpperCase();
  if (kind === 'secret') return value;
  const text = value.normalize().trim().replace(/\s+/g, ' ');
  // In a code or a password upper case matters, in a name or an address of a mail it does not
  return kind !== 'email' && /\d/.test(text) ? text : text.toLowerCase();
}

function passesLuhn(found: string): boolean {
  let sum = 0;
  let place = 0;
  for (let index = found.length - 1; index >= 0; index--) {
    const digit = found.charCodeAt(index) - 48;
    if (digit < 0 || digit > 9) continue;
    const value = place++ % 2 === 0 ? digit : digit * 2;
    sum += value > 9 ? value - 9 : value;
  }
  return sum % 10 === 0;
}

const IBAN_CHARACTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The first four characters go to the end, letters count as 10 to 35, and the whole number divided by 97 has to leave 1 */
function isIban(found: string): boolean {
  let remainder = 0;
  for (const character of (found.slice(4) + found.slice(0, 4)).toUpperCase()) {
    const value = IBAN_CHARACTERS.indexOf(character);
    if (value >= 0) remainder = (remainder * (value > 9 ? 100 : 10) + value) % 97;
  }
  return remainder === 1;
}

const digitsOf = (row: string) => Array.from(row, Number);
const VERHOEFF_PRODUCT = [
  '0123456789', '1234067895', '2340178956', '3401289567', '4012395678',
  '5987604321', '6598710432', '7659821043', '8765932104', '9876543210',
].map(digitsOf);
const VERHOEFF_ORDER = [
  '0123456789', '1576283094', '5803796142', '8916043527',
  '9453126870', '4286573901', '2793806415', '7046913258',
].map(digitsOf);

function passesVerhoeff(digits: string): boolean {
  let check = 0;
  for (let place = 0; place < digits.length; place++) {
    const digit = VERHOEFF_ORDER[place % 8]?.[Number(digits[digits.length - 1 - place])] ?? 0;
    check = VERHOEFF_PRODUCT[check]?.[digit] ?? 0;
  }
  return check === 0;
}
