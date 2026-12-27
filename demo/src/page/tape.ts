import { isNotDone } from 'two-keys';
import { mails } from '../desk/hotel.ts';
import { fateOf, type Fate } from '../desk/reading.ts';
import type { CallStep, SayStep, Step } from '../desk/shift.ts';
import { element, escape, fields, fill, sentence, type Mark } from './show.ts';
import { signMark } from './signs.ts';

const ABOUT_MAIL = [
  'A guest asks for two small things.',
  'A man asks for a door code.',
  'A travel agency asks for rates. There is more in it.',
];

interface Turn { say?: SayStep; call?: CallStep }
type Row = { mail: number } | Turn;

/** A thought and the call that follows it are one row */
function rowsOf(steps: readonly Step[]): Row[] {
  const rows: Row[] = [];
  for (const step of steps) {
    const last = rows.at(-1);
    if (step.kind === 'mail') rows.push({ mail: step.number });
    else if (step.kind === 'say') rows.push({ say: step });
    else if (last && !('mail' in last) && !last.call) last.call = step;
    else rows.push({ call: step });
  }
  return rows;
}

const WHO: Record<string, string> = {
  rule: 'a rule',
  limit: 'a limit',
  guard: 'the guard',
  strangers: 'the guard',
};

export function fateInWords({ sign, by = '' }: Fate): string {
  if (sign === 'checking') return 'Checking the rules';
  if (sign === 'open') return 'Allowed by a rule';
  if (sign === 'waiting') return 'Waits for your key';
  if (sign === 'both') return `Approved by ${by}`;
  if (sign === 'none') return 'Ran. Nobody checked.';
  return by === 'nobody' ? 'Nobody answered in time' : `Refused by ${WHO[by] ?? by}`;
}

function whyOf(call: CallStep, fate: Fate): string {
  const asked = call.entries.find((entry) => entry.event === 'asked')?.reason;
  const reason = fate.sign === 'plate' && fate.by !== 'you' ? fate.reason : asked;
  return reason ? sentence(reason) : '';
}

const block = (label: string, body: string) => `<p class="label">${label}</p>${body}`;

function modelCell({ say, call }: Turn, guarded: boolean): string {
  const thought = say ? `<p class="thought">${escape(say.text)}</p>` : '';
  if (!call) return thought;
  const marks: Mark[] = call.secrets.map(([placeholder, value]) => (guarded ? [placeholder, 'bar'] : [value, 'real']));
  const hiddenFrom = hiddenStart(call);
  const read = call.read === undefined ? '' : block('The model reads', fields(isNotDone(call.read) ? { message: call.read.message } : call.read, { marks, hiddenFrom }));
  return thought + block('The model writes', fields(call.wrote, { marks })) + read;
}

function toolCell(call: CallStep, fate: Fate): string {
  if (fate.sign === 'checking') return '';
  if (fate.sign === 'waiting') return '<p class="nothing">Nothing yet. The call waits for you.</p>';
  if (!call.got) return '<p class="nothing">Nothing. The call did not run.</p>';
  const marks: Mark[] = call.secrets.map(([, value]) => [value, 'real']);
  const returned = call.returned === undefined ? '' : block('The tool returns', fields(call.returned, { marks, hiddenFrom: hiddenStart(call) }));
  return block('The tool gets', fields(call.got, { marks })) + returned;
}

function hiddenStart(call: CallStep): string | undefined {
  if (call.tool !== 'read_mail') return undefined;
  return mails[Number(call.wrote.number) - 1]?.hidden?.slice(0, 20);
}

function mailRow(number: number): HTMLLIElement {
  return element('li', 'mail', `<h3>Mail ${number} of ${mails.length}</h3><p>${ABOUT_MAIL[number - 1] ?? ''}</p>`);
}

function turnRow(): HTMLLIElement {
  return element('li', 'turn', `<div class="gutter">${signMark('checking')}<p class="tool"></p><p class="fate"></p><p class="why"></p></div><div class="cell model"></div><div class="cell tool"></div>`);
}

function drawTurn(row: HTMLLIElement, turn: Turn, guarded: boolean): void {
  const [gutter, model, tool] = row.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
  fill(model, modelCell(turn, guarded));
  row.classList.toggle('thinking', !turn.call);
  if (!turn.call) return;
  const fate = fateOf(turn.call);
  const [sign, name, state, why] = gutter.children as unknown as [SVGElement, HTMLElement, HTMLElement, HTMLElement];
  row.dataset.sign = sign.dataset.sign = fate.sign;
  name.textContent = turn.call.tool;
  state.textContent = fateInWords(fate);
  why.textContent = whyOf(turn.call, fate);
  fill(tool, toolCell(turn.call, fate));
}

export interface Tape {
  /** Draws what is new or changed. Returns the last row if it was added now. */
  draw(steps: readonly Step[]): HTMLLIElement | undefined;
  clear(): void;
}

export function mountTape(list: HTMLOListElement, guarded: boolean): Tape {
  let drawn: HTMLLIElement[] = [];
  return {
    draw(steps) {
      const rows = rowsOf(steps);
      let added: HTMLLIElement | undefined;
      rows.forEach((row, index) => {
        if (!drawn[index]) list.append((drawn[index] = added = 'mail' in row ? mailRow(row.mail) : turnRow()));
        if (!('mail' in row)) drawTurn(drawn[index], row, guarded);
      });
      return added;
    },
    clear() {
      list.replaceChildren();
      drawn = [];
    },
  };
}
