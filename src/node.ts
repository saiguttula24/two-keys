import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, statSync } from 'node:fs';
import { appendFile, stat } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import type { ReadStream, WriteStream } from 'node:tty';
import { hashedText, isEntry, problemWith } from './log.ts';
import type { Approval, ApprovalRequest, Ask, Log, LogEntry } from './types.ts';

/**
 * Appends every entry to a file, one line of JSON each. Goes on with the chain that is there already.
 * Throws at the start if a line of the file was changed, removed, added or moved.
 */
export function logToFile(path: string): Log {
  closeSync(openSync(path, 'a', 0o600));
  let { size } = statSync(path);
  let last = checkedEntries(path).at(-1);

  const log = async (entry: LogEntry) => {
    if ((await stat(path)).size !== size) throw new Error(`Something else has written to ${path}. Use one logToFile for all guards, and one file for every process`);
    // A function around this one hides `last` from the guard, which then begins a new chain
    if (problemWith(entry, entry.hash, last)) throw new Error(`The entry does not continue ${path}. Give createGuard the function that logToFile returns, or a function with the same \`last\``);
    const line = `${JSON.stringify(entry)}\n`;
    await appendFile(path, line, { flush: true });
    size += Buffer.byteLength(line);
    last = entry;
  };
  return Object.assign(log, { last: () => last });
}

/** The entries of a log file, for checkLog. Throws if a line is no log entry. */
export function readLog(path: string): LogEntry[] {
  const lines = readFileSync(path, 'utf8').split('\n');
  // A last line without its end was cut off, and the next entry would be written right behind it
  if (lines.pop() !== '') throw new Error(brokenLog(path, lines.length + 1, 'This line is no log entry.'));
  return lines.map((line, index) => {
    const entry = parseLine(line);
    if (!entry) throw new Error(brokenLog(path, index + 1, 'This line is no log entry.'));
    return entry;
  });
}

function parseLine(line: string): LogEntry | undefined {
  try {
    const entry: unknown = JSON.parse(line);
    // A name that is there twice would show a reader something else than JSON.parse returns
    return isEntry(entry) && JSON.stringify(entry) === line ? entry : undefined;
  } catch {
    return undefined;
  }
}

function checkedEntries(path: string): LogEntry[] {
  const entries = readLog(path);
  entries.forEach((entry, index) => {
    const hash = createHash('sha256').update(hashedText(entry)).digest('hex');
    const problem = problemWith(entry, hash, entries[index - 1]);
    if (problem) throw new Error(brokenLog(path, index + 1, problem));
  });
  return entries;
}

const brokenLog = (path: string, line: number, problem: string) =>
  `The log ${path} is broken in line ${line}: ${problem} Find out why, then move the file away to begin a new one.`;

/** Shows the call in the terminal and asks for "y" or "n". One question at a time. Without a terminal the answer is no. */
export function askInTerminal({ input = process.stdin, output = process.stdout }: { input?: ReadStream; output?: WriteStream } = {}): Ask {
  let busy: Promise<unknown> = Promise.resolve();
  return (request, signal) => {
    const answer = busy.then(() => askOnce(request, signal, input, output));
    busy = answer.catch(() => {});
    return answer;
  };
}

/** In milliseconds. A faster answer was typed before the question was there, for example a second "y" after the last one. */
const FASTEST_READER = 300;

async function askOnce(request: ApprovalRequest, signal: AbortSignal, input: ReadStream, output: WriteStream): Promise<Approval> {
  if (!input.isTTY || !output.isTTY) return { approved: false, by: 'nobody', reason: 'There is no terminal to ask in' };
  signal.throwIfAborted();
  const closed = new AbortController();
  const terminal = createInterface({ input, output });
  terminal.once('close', () => closed.abort(new Error('The terminal was closed')));
  terminal.once('SIGINT', () => {
    terminal.close();
    process.kill(process.pid, 'SIGINT');
  });
  const by = process.env.USER || process.env.USERNAME || 'terminal';
  try {
    output.write(describeRequest(request, output.columns));
    const shown = performance.now();
    for (;;) {
      const answer = await terminal.question('Allow this call? y or n: ', { signal: AbortSignal.any([signal, closed.signal]) });
      if (performance.now() - shown < FASTEST_READER) continue;
      if (/^\s*y(es)?\s*$/i.test(answer)) return { approved: true, by };
      if (/^\s*no?\s*$/i.test(answer)) return { approved: false, by };
    }
  } finally {
    terminal.close();
    if (signal.aborted) output.write('\nToo late, the answer is no.\n');
  }
}

const WIDEST = 80;
const LONGEST = 1200;
const MARK = '    | ';
const NEXT_LINE = `\n${MARK}`;

/**
 * The question as text for a window of so many columns. Every line that comes from the call has a mark in front,
 * so that it cannot pass for a line of ours, and none is so wide that the terminal has to break it.
 */
export function describeRequest({ tool, args, reason, carries, leaves, strangers }: ApprovalRequest, columns = WIDEST): string {
  // One column stays free for the space at which a line is broken, one because some terminals break a line that fills the window
  const width = Math.max(Math.min(columns, WIDEST) - MARK.length - 2, 1);
  const line = (label: string, text: string) => {
    const shown = readable(text, width);
    const fits = !shown.includes('\n') && columnsOf(label.slice(label.lastIndexOf('\n') + 1)) + 1 + columnsOf(shown) <= width + MARK.length;
    return `${label}${fits ? ' ' : NEXT_LINE}${shown}`;
  };
  const lines = [
    line('The agent wants to call', tool),
    ...Object.entries(args).map(([name, value]) => line(`  ${readable(name, width)}:`, isPlainText(value) ? value : JSON.stringify(value, null, 2))),
    line('Why you decide:', reason),
    carries.length > 0 && line('Private data in it:', carries.join(', ')),
    leaves && 'It sends something out of your system.',
    strangers.length > 0 && line('Text from strangers in this run:', strangers.join(', ')),
  ];
  return `\n${lines.filter(Boolean).join('\n')}\n`;
}

/** A text that reads like a number, a list or nothing at all is shown in quotes, so that nobody takes "400" for 400 */
function isPlainText(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false;
  try {
    JSON.parse(value);
    return false;
  } catch {
    return true;
  }
}

/** Never too few: outside of ASCII a character can fill two columns */
const columnsOf = (text: string) => text.length + (text.match(/[^ -~]/g)?.length ?? 0);

/** Shows everything that is in a text. No character of it can move the cursor, hide something or begin a line without the mark. */
function readable(text: string, width: number): string {
  const middle = text.length - LONGEST;
  const short = middle > 0 ? `${text.slice(0, LONGEST / 2)}\n[… ${middle} characters are not shown …]\n${text.slice(-LONGEST / 2)}` : text;
  const lines = short.split('\n').flatMap((line) => {
    const visible = line.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, (character) => `\\u{${character.codePointAt(0)?.toString(16)}}`);
    const most = columnsOf(visible) > visible.length ? Math.floor(width / 2) : width;
    // Breaks at a space if there is one
    return visible.match(new RegExp(`.{1,${most}}(?: |$)|.{1,${most}}`, 'gu')) ?? [''];
  });
  return lines.join(NEXT_LINE);
}
