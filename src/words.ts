import type { NotDone } from './types.ts';

const refusals = new WeakSet<object>();
const guardedTools = new WeakMap<object, object>();

export function notDone(...sentences: string[]): NotDone {
  const answer: NotDone = Object.freeze({ done: false, message: sentences.map(sentence).join(' ') });
  refusals.add(answer);
  return answer;
}

/** Did the call not happen? A tool may return { done: false, message } itself, so the shape alone does not tell. */
export function isNotDone(result: unknown): result is NotDone {
  return typeof result === 'object' && result !== null && refusals.has(result);
}

function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** What went wrong, whatever was thrown */
export function messageOf(error: unknown): string {
  try {
    return String(error instanceof Error ? error.message : error) || 'no reason given';
  } catch {
    return 'no reason given';
  }
}

export function markGuarded<T extends object>(tool: T, run: object): T {
  guardedTools.set(tool, run);
  return tool;
}

/** The run that guards this tool already, if any */
export const guardOf = (tool: object) => guardedTools.get(tool);

/** A misspelled setting would be ignored without a word, so it is an error */
export function onlyKnown(what: string, settings: object, known: readonly string[]): void {
  const wrong = Object.keys(settings).find((name) => !known.includes(name));
  if (wrong !== undefined) throw new TypeError(`${what}: there is no "${wrong}". There is ${known.join(', ')}.`);
}
