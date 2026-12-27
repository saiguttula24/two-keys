import { freeze } from './data.ts';
import type { Approval, ApprovalRequest, Ask } from './types.ts';
import { messageOf } from './words.ts';

const nobody = (reason: string): Approval => ({ approved: false, by: 'nobody', reason });

/** Asks a person and waits as long as there is patience. Everything but a clear yes in time is a no. */
export async function askPerson(ask: Ask | undefined, facts: Omit<ApprovalRequest, 'askedAt' | 'expiresAt'>, patience: number): Promise<Approval> {
  if (!ask) return nobody('A person has to decide, but nobody can be asked');
  const now = Date.now();
  const expires = now + patience;
  const request = freeze({ ...facts, askedAt: new Date(now).toISOString(), expiresAt: new Date(expires).toISOString() });
  const tooLate = nobody('Nobody answered in time');
  const waiting = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Approval>((resolve) => {
    timer = setTimeout(() => resolve(tooLate), patience);
  });
  try {
    const answer: unknown = await Promise.race([ask(request, waiting.signal), timeout]);
    // A computer that was asleep can deliver an old yes before the timer
    return Date.now() < expires ? readAnswer(answer) : tooLate;
  } catch (error) {
    return nobody(`The question could not be asked: ${messageOf(error)}`);
  } finally {
    clearTimeout(timer);
    waiting.abort();
  }
}

function readAnswer(answer: unknown): Approval {
  const { approved, by, reason } = (answer ?? {}) as Record<string, unknown>;
  if (typeof approved !== 'boolean' || typeof by !== 'string' || by === '') return nobody('The answer could not be read');
  return approved ? { approved, by } : { approved, by, reason: typeof reason === 'string' ? reason : undefined };
}
