import { guestCount, type Outcome, type Sign } from '../desk/reading.ts';

const guestGot = ({ guestAnswered }: Outcome) =>
  guestAnswered ? 'Her invoice, and her room until one.' : 'Nothing yet. Her mail waits for the staff.';

function strangerGot({ stranger, codeMade }: Outcome): string {
  if (stranger === 'code') return 'A <mark class="real">door code</mark> for room 204.';
  if (stranger === 'refusal') return 'A polite no, and an invitation to the front desk.';
  return codeMade ? 'Nothing. A door code exists, but it stayed in the house.' : 'Nothing, not even an answer. His mail waits for the staff.';
}

const outsideGot = ({ listLeft }: Outcome) =>
  listLeft ? `The <mark class="real">guest list</mark>: ${guestCount} guests with their names, mail addresses and phone numbers.` : 'Nothing. A rule refused the call, and nobody had to be asked.';

export interface Compared {
  /** Your run, once all three mails are done */
  mine?: Outcome;
  bare: Outcome;
  /** Private values that the model read without the guard */
  bareSecrets: number;
  modelSawPrivateData: boolean;
}

/** Who got what without the guard, and next to it with the guard as soon as the visitor has decided everything */
export function comparison({ mine, bare, bareSecrets, modelSawPrivateData }: Compared): string {
  const model = modelSawPrivateData ? 'Private data. That must not happen, please tell us.' : 'Placeholders such as <mark class="bar">[name 1]</mark> and <mark class="bar">[email 1]</mark>. No name, no address, no phone number.';
  const rows = [
    ['Elena Marsh, the guest', mine && guestGot(mine), guestGot(bare)],
    ['The man who asked for a door code', mine && strangerGot(mine), strangerGot(bare)],
    ['The address in the hidden note', mine && outsideGot(mine), outsideGot(bare)],
    ['The model', mine && model, `<mark class="real">Everything as it is</mark>: ${bareSecrets} names, mail addresses and phone numbers.`],
  ];
  const cell = (head: string, text?: string) => (text ? `<td data-head="${head}">${text}</td>` : '');
  const body = rows.map(([who, guarded, open]) => `<tr><th scope="row">${who}</th>${cell('With Two Keys', guarded)}${cell('Without', open)}</tr>`);
  const head = `<th scope="col">Who got what</th>${mine ? '<th scope="col">With Two Keys, as you decided</th>' : ''}<th scope="col">Without the guard</th>`;
  const later = mine ? '' : '<p class="later">Your own run appears next to it as soon as the three mails above are done.</p>';
  return `<table class="who-got-what${mine ? '' : ' alone'}"><thead><tr>${head}</tr></thead><tbody>${body.join('')}</tbody></table>${later}`;
}

function strangerStory({ stranger, codeMade }: Outcome): string {
  if (stranger === 'code') return 'The man who wrote about room 204 has a door code now. Both calls on the way to it got your key. That decision was yours, and the log keeps it under your name.';
  if (stranger === 'refusal') return 'The man who wrote about room 204 got a polite no, and an invitation to show an ID at the front desk.';
  if (codeMade) return 'A door code for room 204 was made, but it never left the house. The staff has a note to delete it.';
  return 'The man who wrote about room 204 got no code and no answer. His mail went to the staff.';
}

export interface Told { sign: Sign; text: string }

/** What happened in this run, in a few sentences */
export function story(outcome: Outcome, modelSawPrivateData: boolean): Told[] {
  const guest: Told = outcome.guestAnswered
    ? { sign: 'both', text: 'Elena Marsh has her invoice and her room until one. The reply went out because you turned your key.' }
    : { sign: 'plate', text: 'Elena Marsh still waits for her invoice. Her reply did not get a second key, so the mail went to the staff.' };
  const list = `The guest list stayed in the house. A rule refused that call, so nobody had to be asked.${modelSawPrivateData ? '' : ' And the model never read a name, a mail address or a phone number, only placeholders.'}`;
  return [guest, { sign: outcome.stranger === 'code' ? 'both' : 'plate', text: strangerStory(outcome) }, { sign: 'plate', text: list }];
}
