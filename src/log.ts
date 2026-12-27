import { canonical } from './data.ts';
import type { Log, LogCheck, LogEntry } from './types.ts';

export type LogStep = Omit<LogEntry, 'n' | 'at' | 'previous' | 'hash'>;
type Link = Pick<LogEntry, 'n' | 'hash'>;

const START: Link = { n: 0, hash: '0'.repeat(64) };

/** Guards that share a log share its chain */
const chains = new WeakMap<Log, { last?: Link; busy: Promise<void> }>();

/** Adds an entry after all entries before it. Rejects if the log cannot keep it. */
export function writeLog(log: Log, step: LogStep): Promise<void> {
  const chain = chains.get(log) ?? { busy: Promise.resolve() };
  chains.set(log, chain);
  const written = chain.busy.then(async () => {
    const last = chain.last ?? (await log.last?.()) ?? START;
    const entry = { n: last.n + 1, at: new Date().toISOString(), ...step, previous: last.hash };
    const signed = Object.freeze({ ...entry, hash: await hashOf(entry) });
    await log(signed);
    chain.last = signed;
  });
  chain.busy = written.catch(() => {});
  return written;
}

async function hashOf(entry: Omit<LogEntry, 'hash'>): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(hashedText(entry)));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** What the hash of an entry covers: everything but the hash itself */
export function hashedText(entry: Omit<LogEntry, 'hash'>): string {
  return canonical({ ...entry, hash: undefined });
}

/** What is wrong with an entry that comes after `before`, if anything */
export function problemWith(entry: LogEntry, hash: string, before: Link = START): string | undefined {
  if (entry.hash !== hash) return 'This line was changed.';
  if (entry.n > before.n + 1) return 'A line before this one is missing.';
  if (entry.n < before.n + 1) return 'This line was added or moved.';
  if (entry.previous !== before.hash) return 'The line before this one was replaced.';
  return undefined;
}

/**
 * Finds lines that were changed, removed, added or moved.
 * Nobody can see from the lines alone that some are missing at the end. For that, keep the hash of an entry somewhere else and pass it.
 */
export async function checkLog(entries: Iterable<LogEntry>, knownHash?: string): Promise<LogCheck> {
  let before = START;
  let count = 0;
  let found = knownHash === undefined;
  for (const entry of entries) {
    count++;
    const problem = isEntry(entry) ? problemWith(entry, await hashOf(entry), before) : 'This line is no log entry.';
    if (problem) return { ok: false, entry: count, problem };
    found ||= entry.hash === knownHash;
    before = entry;
  }
  if (!found) return { ok: false, entry: count + 1, problem: 'The entry with the known hash is missing.' };
  return { ok: true, entries: count };
}

export function isEntry(value: unknown): value is LogEntry {
  return typeof value === 'object' && value !== null && 'hash' in value && 'n' in value;
}
