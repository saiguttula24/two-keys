import type { ApprovalRequest, Ask, LogEntry } from 'two-keys';

export const yes: Ask = async () => ({ approved: true, by: 'Sai' });
export const no: Ask = async () => ({ approved: false, by: 'Sai' });

/** A log in memory */
export function memoryLog() {
  const entries: LogEntry[] = [];
  return { entries, log: (entry: LogEntry) => void entries.push(entry), events: () => entries.map(({ event }) => event) };
}

/** Says yes to everything and remembers what it was asked */
export function curiousPerson() {
  const requests: ApprovalRequest[] = [];
  const ask: Ask = async (request) => {
    requests.push(request);
    return { approved: true, by: 'Sai' };
  };
  return { requests, ask };
}

/** A tool that remembers what it got */
export function spy<A = any>(result: unknown = 'done') {
  const got: A[] = [];
  const tool = (args: A) => {
    got.push(args);
    return result;
  };
  return Object.assign(tool, { got });
}

export const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
