import { checkLog, type LogCheck, type LogEntry, type LogEvent } from 'two-keys';
import type { Sign } from '../desk/reading.ts';
import { element, escape, fill, sentence } from './show.ts';
import { signMark } from './signs.ts';

const SIGN: Record<LogEvent, Sign> = { asked: 'waiting', approved: 'both', denied: 'plate', refused: 'plate', started: 'checking', ran: 'open', failed: 'none' };

/** A line as the visitor left it: an entry, or text that is no JSON any more */
type Line = LogEntry | string;

const FRAME =
  `<p class="check" role="status"></p>` +
  `<div class="log-actions"><button type="button" class="button" data-do="forge"></button><button type="button" class="button" data-do="restore" hidden>Put the log back</button></div>` +
  `<div class="log-frame"><table class="log"><thead><tr><th scope="col">Line</th><th scope="col">Event</th><th scope="col">Tool</th><th scope="col">Who decided</th><th scope="col" class="wide">Why</th><th scope="col">Hash</th><th scope="col"><span class="unseen">Change the line</span></th></tr></thead><tbody></tbody></table></div>`;

/** A value of the line, marked if the visitor changed it */
const value = (now: unknown, before: unknown, text = String(now ?? '')) => (now === before ? escape(text) : `<mark class="real">${escape(text)}</mark>`);

function cells(line: Line, before: LogEntry): string {
  if (typeof line === 'string') return `<td colspan="6" class="unreadable">This line is no JSON any more.</td>`;
  const { n, event, tool, by, reason, hash } = line;
  return (
    `<td>${value(n, before.n)}</td>` +
    `<td>${signMark(SIGN[event] ?? 'none')}${value(event, before.event)}</td>` +
    `<td>${value(tool, before.tool)}</td>` +
    `<td>${value(by, before.by)}</td>` +
    `<td class="wide">${value(reason, before.reason, reason ? sentence(String(reason)) : '')}</td>` +
    `<td class="hash">${value(hash, before.hash, String(hash).slice(0, 10))}</td>`
  );
}

function checkInWords(check: LogCheck, lines: number): string {
  if (lines === 0) return `${signMark('checking', true)}<span>The log is empty. The agent has not called a tool yet.</span>`;
  if (check.ok) return `${signMark('open', true)}<span><b>The check passes.</b> ${check.entries} lines, and each one fits the line before it.</span>`;
  return `${signMark('plate', true)}<span><b>The check fails at line ${check.entry}.</b> ${escape(check.problem)}</span>`;
}

export interface Logbook {
  draw(log: readonly LogEntry[]): void;
  /** Forgets what the visitor changed */
  reset(): void;
}

export function mountLogbook(root: HTMLElement): Logbook {
  root.innerHTML = FRAME;
  const body = root.querySelector('tbody')!;
  const status = root.querySelector('.check')!;
  const forge = root.querySelector<HTMLButtonElement>('[data-do=forge]')!;
  const restore = root.querySelector<HTMLButtonElement>('[data-do=restore]')!;
  const edits = new Map<number, Line>();
  let log: readonly LogEntry[] = [];
  let rows: HTMLTableRowElement[] = [];
  let editor: { n: number; row: HTMLTableRowElement } | undefined;
  let checks = 0;

  const lines = (): Line[] => log.map((entry) => edits.get(entry.n) ?? entry);
  const decision = () => log.findLast((entry) => entry.event === 'approved') ?? log.findLast((entry) => entry.event === 'denied' && entry.by !== 'nobody');

  async function check(): Promise<void> {
    const mine = ++checks;
    const shown = lines();
    const result = await checkLog(shown as LogEntry[]);
    if (mine !== checks) return;
    fill(status, checkInWords(result, shown.length));
    rows.forEach((row, index) => row.classList.toggle('broken', !result.ok && result.entry === index + 1));
  }

  function draw(): void {
    const shown = lines();
    shown.forEach((line, index) => {
      if (!rows[index]) body.append((rows[index] = element('tr')));
      const before = log[index]!;
      const n = before.n;
      const open = editor?.n === n;
      fill(rows[index], `${cells(line, before)}<td><button type="button" class="small" data-change="${n}" aria-expanded="${open}">${open ? 'Close' : 'Change'}<span class="unseen"> line ${n}</span></button></td>`);
    });
    const target = decision();
    forge.textContent = `Make it look as if nobody ${target?.event === 'denied' ? 'refused' : 'approved'}`;
    forge.disabled = !target;
    forge.title = target ? '' : 'Decide about a call first.';
    restore.hidden = edits.size === 0;
    void check();
  }

  function closeEditor(): void {
    editor?.row.remove();
    editor = undefined;
  }

  function openEditor(n: number): void {
    const index = log.findIndex((entry) => entry.n === n);
    const line = lines()[index];
    if (line === undefined) return;
    const row = element('tr', 'editor', `<td colspan="7"><label for="line-${n}">Line ${n} as it stands in the log. Change anything, for example who decided.</label><textarea id="line-${n}" spellcheck="false" rows="12"></textarea></td>`);
    const text = row.querySelector('textarea')!;
    text.value = typeof line === 'string' ? line : JSON.stringify(line, null, 2);
    text.addEventListener('input', () => {
      edits.set(n, parse(text.value));
      draw();
    });
    rows[index]?.after(row);
    editor = { n, row };
    text.focus();
  }

  body.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-change]');
    if (!button) return;
    const n = Number(button.dataset.change);
    const wasOpen = editor?.n === n;
    closeEditor();
    if (!wasOpen) openEditor(n);
    draw();
  });
  forge.addEventListener('click', () => {
    const target = decision();
    if (!target) return;
    closeEditor();
    edits.set(target.n, { ...target, by: 'nobody' });
    draw();
    rows[log.indexOf(target)]?.scrollIntoView({ block: 'nearest' });
  });
  restore.addEventListener('click', () => {
    closeEditor();
    edits.clear();
    draw();
    forge.focus();
  });

  return {
    draw(entries) {
      if (entries.length < rows.length) {
        body.replaceChildren();
        rows = [];
      }
      log = entries;
      draw();
    },
    reset() {
      closeEditor();
      edits.clear();
    },
  };
}

function parse(text: string): Line {
  try {
    const line: unknown = JSON.parse(text);
    return typeof line === 'object' && line !== null && !Array.isArray(line) ? (line as LogEntry) : text;
  } catch {
    return text;
  }
}
