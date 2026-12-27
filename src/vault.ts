import { type Leaf, mapData } from './data.ts';
import { findByForm, FORMS, joinSpans, type Span, standardForm } from './patterns.ts';
import type { HideOptions, PrivateKind } from './types.ts';
import { onlyKnown } from './words.ts';

interface Kept {
  kind: PrivateKind;
  placeholder: string;
  value: string;
}

/** "[email 1]", and how models vary it: "[Email 1]", "[email1]", "[EMAIL_1]" */
const PLACEHOLDER = /\[[\s\p{Cf}]{0,3}(\p{L}[\p{L}\p{M}\p{Cf} _-]{0,31}?)[\s\p{Cf}_#-]{0,3}(\d{1,6})[\s\p{Cf}]{0,3}\]/gu;
/** No kind has this name */
const PLACEHOLDER_ITSELF = '';
const KIND = /^\p{L}[\p{L}\p{M} _-]{0,31}$/u;
/**
 * Shorter values, such as an age, are hidden in their field only. In a text they would hit too much. Chinese names can have two characters.
 * Longer ones are no names, and a stranger could make the search for them slow.
 */
const isName = (value: string) => value.trim().length >= (/\p{sc=Han}/u.test(value) ? 2 : 3) && value.length <= 200;

const plainKind = (kind: string) => kind.normalize().replace(/[^\p{L}\p{M}]/gu, '').toLowerCase();
const plainField = (field: string) => field.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

const LETTER = '\\p{L}\\p{N}';
const NO_SPACES = '\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Thai}\\p{sc=Lao}\\p{sc=Khmer}';
/** A word, one character of a script that writes no spaces between words, or one sign */
const PART = `[${NO_SPACES}]|(?:(?![${NO_SPACES}])[${LETTER}])+|[^\\s${LETTER}]`;
const PARTS = new RegExp(PART, 'gu');
/** The next part from one place on, and whether that place is the beginning of a part */
const NEXT_PART = new RegExp(`\\s*(${PART})`, 'yu');
const BEGINNING = new RegExp(`(?<![${LETTER}])|(?<=[${NO_SPACES}])|(?=[${NO_SPACES}]|[^${LETTER}])`, 'yu');

/** The kept values as a tree of their parts, so that a text is searched once, however many values there are */
interface Words {
  kept?: Kept;
  next: Map<string, Words>;
}

/** Checks the options once and returns a function that makes an empty vault for every run */
export function vaultMaker(options: HideOptions = {}): () => Vault {
  onlyKnown('hide', options, ['patterns', 'fields']);
  const kinds = new Map(FORMS.map(({ kind }) => [plainKind(kind), kind]));
  const wanted = options.patterns ?? 'all';
  const wrong = Array.isArray(wanted) && wanted.find((kind) => !FORMS.some((form) => form.kind === kind));
  if (wrong) throw new TypeError(`hide.patterns: there is no pattern for "${wrong}". There is one for ${[...kinds.values()].join(', ')}.`);
  const forms = FORMS.filter((form) => wanted === 'all' || wanted.includes(form.kind));

  const fields = new Map<string, PrivateKind>();
  for (const [kind, names] of Object.entries(options.fields ?? {})) {
    addKind(kinds, kind);
    if (!Array.isArray(names)) throw new TypeError(`hide.fields.${kind} must be a list of field names`);
    for (const name of names) fields.set(plainField(name), addKind(kinds, kind));
  }
  return () => createVault(forms, fields, new Map(kinds));
}

/** Returns the spelling of the kind that came first: "Name" and "name" are the same */
function addKind(kinds: Map<string, PrivateKind>, kind: PrivateKind): PrivateKind {
  if (!KIND.test(kind)) throw new TypeError(`"${kind}" cannot name a kind of private data. Use a word such as "name", without digits.`);
  const first = kinds.get(plainKind(kind)) ?? kind;
  kinds.set(plainKind(kind), first);
  return first;
}

export type Vault = ReturnType<typeof createVault>;
type Filter = (kind: PrivateKind) => boolean;

/** Keeps the real values of one run and the placeholders that stand for them */
function createVault(forms: typeof FORMS, fields: ReadonlyMap<string, PrivateKind>, kinds: Map<string, PrivateKind>) {
  const byValue = new Map<string, Kept>();
  const byPlaceholder = new Map<string, Kept>();
  const inText: Words = { next: new Map() };
  /** The first characters of all values in `inText`, in lower case */
  const firsts = new Set<number>();
  const foreign = new Set<string>();
  const counts = new Map<string, number>();

  const nameOf = (kind: string, number: string | number) => `${plainKind(kind)} ${Number(number)}`;

  const standardName = (kind: PrivateKind, value: string) => `${kind}: ${standardForm(kind, value)}`;
  const isKnown = (kind: PrivateKind, value: string) => byValue.has(standardName(kind, value));

  function keep(kind: PrivateKind, value: string, everywhere = true): Kept {
    const name = standardName(kind, value);
    const kept = byValue.get(name) ?? add(kind, value);
    byValue.set(name, kept);
    if (everywhere) {
      let words = inText;
      for (const [part] of value.normalize().matchAll(PARTS)) {
        const word = part.toLowerCase();
        if (words === inText) firsts.add(word.charCodeAt(0));
        const next = words.next.get(word) ?? { next: new Map() };
        words.next.set(word, next);
        words = next;
      }
      words.kept ??= kept;
    }
    return kept;
  }

  function add(kind: PrivateKind, value: string): Kept {
    let number = counts.get(kind) ?? 0;
    do number++;
    while (foreign.has(nameOf(kind, number)));
    counts.set(kind, number);
    const kept = { kind, value, placeholder: `[${kind} ${number}]` };
    byPlaceholder.set(nameOf(kind, number), kept);
    return kept;
  }

  /** Text from outside must not contain anything that reads like one of our placeholders */
  function disarm(text: string): string {
    return text.normalize().replace(PLACEHOLDER, (found, kind: string, number: string) => {
      if (kinds.has(plainKind(kind))) return `(${kind} ${number})`;
      // Not one of ours yet. It never will be: `add` leaves this number out.
      foreign.add(nameOf(kind, number));
      return found;
    });
  }

  /** Our placeholders in what the model wrote. They stay as they are, also if a kept value is "card" or "1". */
  function findPlaceholders(text: string): Span[] {
    const own = [...text.matchAll(PLACEHOLDER)].filter(([, kind = '', number = '']) => byPlaceholder.has(nameOf(kind, number)));
    return own.map(({ 0: found, index: start }) => ({ kind: PLACEHOLDER_ITSELF, start, end: start + found.length }));
  }

  /** Kept values as whole words, in upper and lower case and with any spaces between the words */
  function findKept(text: string): Span[] {
    const spans: Span[] = [];
    /** Values that have begun and can go on, each with the place where it began */
    let open: [words: Words, start: number][] = [];
    for (let at = 0; firsts.size > 0 && at < text.length; at++) {
      BEGINNING.lastIndex = NEXT_PART.lastIndex = at;
      // Read part by part only where a value can begin or goes on. Everywhere else a look at one character is enough.
      if (open.length === 0 && !(firsts.has(text.charAt(at).toLowerCase().charCodeAt(0)) && BEGINNING.test(text))) continue;
      const [, part] = NEXT_PART.exec(text) ?? [];
      if (part === undefined) break;
      const end = NEXT_PART.lastIndex;
      const begun = [...open, [inText, end - part.length] as const];
      open = [];
      for (const [words, start] of begun) {
        const next = words.next.get(part.toLowerCase());
        if (next?.kept) spans.push({ kind: next.kept.kind, start, end });
        if (next) open.push([next, start]);
      }
      at = end - 1;
    }
    return spans;
  }

  /** Replaces what is private in a text and adds its kinds to `found`. `field` is the name of the field around it. */
  function mask(original: string, found: Set<PrivateKind>, only: Filter, field = ''): string {
    const text = original.normalize();
    const spans = joinSpans([...findPlaceholders(text), ...findKept(text), ...findByForm(text, forms, field, isKnown)]);
    let masked = '';
    let position = 0;
    for (const { kind, start, end } of spans) {
      if (kind === PLACEHOLDER_ITSELF || !only(kind)) continue;
      found.add(kind);
      masked += text.slice(position, start) + keep(kind, text.slice(start, end), false).placeholder;
      position = end;
    }
    return masked + text.slice(position);
  }

  /** Replaces the values of private fields, whatever they are, also in a text that is JSON */
  function maskFields(data: unknown, found: Set<PrivateKind>, only: Filter, clean: (text: string) => string): unknown {
    const change = (leaf: Leaf, path: readonly string[]): Leaf => {
      const text = clean(String(leaf));
      const kind = path.map((field) => fields.get(plainField(field))).findLast((found) => found !== undefined);
      if (kind !== undefined && only(kind) && hasWords(text)) {
        found.add(kind);
        return keep(kind, text, typeof leaf === 'string' && isName(text)).placeholder;
      }
      return typeof leaf === 'string' ? changeInJson(text, (inner) => mapData(inner, change, clean)) : leaf;
    };
    return mapData(data, change, clean);
  }

  /** Is there more in it than our placeholders, spaces and signs? */
  function hasWords(text: string): boolean {
    const rest = text.replace(PLACEHOLDER, (found, kind: string, number: string) => (byPlaceholder.has(nameOf(kind, number)) ? '' : found));
    return /[\p{L}\p{N}]/u.test(rest);
  }

  /** Replaces what is private in plain data. Private fields come first, because their values can also stand in a text before them. */
  function maskData(data: unknown, only: Filter = () => true, clean = (text: string) => text) {
    const found = new Set<PrivateKind>();
    const withoutFields = maskFields(data, found, only, clean);
    const change = (leaf: Leaf, path: readonly string[]) => {
      const text = String(leaf);
      const masked = mask(text, found, only, path.at(-1));
      return masked === text ? leaf : masked;
    };
    return { data: mapData(withoutFields, change, (key) => mask(key, found, only)), kinds: found };
  }

  /** Puts real values in for placeholders, all kinds or only those in `reveal` */
  function showData(data: unknown, reveal?: readonly PrivateKind[]) {
    const shown = new Set<PrivateKind>();
    const unknown = new Set<string>();
    const change = (text: string) =>
      text.replace(PLACEHOLDER, (found, kind: string, number: string) => {
        const kept = byPlaceholder.get(nameOf(kind, number));
        if (!kept) {
          if (kinds.has(plainKind(kind))) unknown.add(found);
          return found;
        }
        if (reveal && !reveal.includes(kept.kind)) return kept.placeholder;
        shown.add(kept.kind);
        return kept.value;
      });
    const changed = mapData(data, (leaf) => (typeof leaf === 'string' ? change(leaf) : leaf), change);
    return { data: changed, kinds: shown, unknown: [...unknown] };
  }

  return {
    keep(kind: PrivateKind, value: string): string {
      const known = addKind(kinds, kind);
      return value.trim() === '' ? value : keep(known, value).placeholder;
    },
    /** For the log: replaces private data in what our own side has written */
    mask: (text: string) => mask(text, new Set(), () => true),
    maskData,
    /** For the model: replaces private data in what comes from outside, and disarms placeholders in it */
    hide: (data: unknown) => maskData(data, () => true, disarm).data,
    showData,
  };
}

/** Changes the data in a text that is JSON. Any other text stays as it is, also JSON without a change. */
function changeInJson(text: string, change: (data: unknown) => unknown): string {
  const data = /^\s*[[{]/.test(text) ? parseJson(text) : undefined;
  if (data === undefined) return text;
  try {
    const changed = JSON.stringify(change(data));
    // Written anew also if it has letters as numbers, such as "Jos\u00e9". Nobody would find a name in that.
    return changed === JSON.stringify(data) && !text.includes('\\u') ? text : changed;
  } catch {
    return '(JSON with too many levels)';
  }
}

function parseJson(text: string): unknown {
  // JavaScript would round long numbers, so they become text
  const exactly = (_key: string, value: unknown, context?: { source?: string }) =>
    Number.isInteger(value) && !Number.isSafeInteger(value) ? (context?.source ?? value) : value;
  try {
    return JSON.parse(text, exactly);
  } catch {
    return undefined;
  }
}
