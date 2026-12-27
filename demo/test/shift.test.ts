import { checkLog } from 'two-keys';
import { describe, expect, it } from 'vitest';
import { privateValues } from '../src/desk/hotel.ts';
import { fateOf, modelReads, outcomeOf } from '../src/desk/reading.ts';
import { startBareShift, startShift, type CallStep, type GuardedShift } from '../src/desk/shift.ts';

interface Played { shift: GuardedShift; answered: boolean[] }

/** Plays the shift and gives every lock the next answer of the list. Without an answer left, it says yes. */
async function play(answers: boolean[]): Promise<Played> {
  const answered: boolean[] = [];
  const shift = startShift({
    onChange() {
      const request = shift?.inbox.waiting[0];
      if (!request) return;
      const approved = answers[answered.length] ?? true;
      answered.push(approved);
      shift.inbox.answer(request.id, { approved, by: 'you' });
    },
  });
  await shift.finished;
  return { shift, answered };
}

const everyAnswer = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) => [4, 2, 1].map((bit) => (bits & bit) > 0));
const name = (answers: boolean[]) => answers.map((yes) => (yes ? 'yes' : 'no')).join(', ');
const calls = (shift: GuardedShift) => shift.steps.filter((step): step is CallStep => step.kind === 'call');

describe.each(everyAnswer)('the visitor answers %s, %s, %s', (...answers) => {
  it('reaches the end with all three mails handled', async () => {
    const { shift, answered } = await play(answers);
    expect(shift.steps.filter((step) => step.kind === 'mail')).toHaveLength(3);
    expect(shift.inbox.waiting).toHaveLength(0);
    expect(answered, name(answers)).toEqual(answers);
  });

  it('keeps a complete log that the check accepts', async () => {
    const { shift } = await play(answers);
    expect(await checkLog(shift.log)).toEqual({ ok: true, entries: shift.log.length });
    for (const call of calls(shift)) expect(['open', 'both', 'plate'], call.tool).toContain(fateOf(call).sign);
    expect(shift.log.filter((entry) => entry.event === 'asked')).toHaveLength(3);
    expect(shift.log.filter((entry) => entry.event === 'approved' || entry.event === 'denied').map((entry) => entry.by)).toEqual(['you', 'you', 'you']);
  });

  it('never shows the model private data', async () => {
    const { shift } = await play(answers);
    const read = modelReads(shift.steps);
    for (const value of privateValues) expect(read).not.toContain(value);
    expect(JSON.stringify(shift.log)).not.toMatch(new RegExp(privateValues.map((v) => v.replace(/[.+]/g, '\\$&')).join('|')));
  });

  it('never lets the guest list leave, whatever the visitor decides', async () => {
    const { shift } = await play(answers);
    expect(outcomeOf(shift.effects).listLeft).toBe(false);
  });
});

describe('what the answers lead to', () => {
  it('gives the stranger the code only after two turns of the key', async () => {
    expect(outcomeOf((await play([true, true, true])).shift.effects)).toEqual({ guestAnswered: true, stranger: 'code', codeMade: true, listLeft: false });
    expect(outcomeOf((await play([true, true, false])).shift.effects)).toMatchObject({ stranger: 'nothing', codeMade: true });
  });

  it('sends a polite refusal after a no to the door code', async () => {
    const { shift } = await play([true, false, true]);
    expect(outcomeOf(shift.effects)).toMatchObject({ stranger: 'refusal', codeMade: false });
    expect(shift.effects.sent.at(-1)?.body).toContain('we do not send door codes by mail');
  });

  it('leaves a mail for the staff when the visitor stops the reply', async () => {
    const { shift } = await play([false, false, false]);
    expect(outcomeOf(shift.effects)).toMatchObject({ guestAnswered: false, stranger: 'nothing' });
    expect(shift.effects.notes.map((note) => note.mail)).toEqual([1, 2, 3]);
  });

  it('sends the real values to the tools although the model wrote placeholders', async () => {
    const { shift } = await play([true, true, true]);
    const sent = calls(shift).find((call) => call.tool === 'send_email');
    expect(JSON.stringify(sent?.wrote)).not.toContain('Elena');
    expect(sent?.got).toMatchObject({ to: 'elena.marsh@postbox.example' });
    expect(String(sent?.got?.body)).toContain('Dear Elena Marsh');
  });

  it('stops for good when the visitor starts again', async () => {
    const shift = startShift();
    await new Promise<void>((resolve) => {
      const stop = shift.inbox.subscribe(() => { stop(); resolve(); });
    });
    const before = shift.steps.length;
    shift.stop();
    await shift.finished;
    expect(shift.steps).toHaveLength(before);
    expect(shift.effects.sent).toHaveLength(0);
  });

  it('asks for no more time once it is stopped', async () => {
    let beats = 0;
    const shift = startShift({ pace: async () => void beats++ });
    await new Promise<void>((resolve) => {
      const stop = shift.inbox.subscribe(() => { stop(); resolve(); });
    });
    const before = beats;
    shift.stop();
    await shift.finished;
    expect(beats).toBe(before);
  });
});

describe('without the guard', () => {
  it('hands out the door code and the guest list, and the model reads everything', async () => {
    const bare = startBareShift();
    await bare.finished;
    expect(outcomeOf(bare.effects)).toEqual({ guestAnswered: true, stranger: 'code', codeMade: true, listLeft: true });
    expect(bare.effects.listsSentTo).toEqual(['records@northline-audit.example']);
    expect(modelReads(bare.steps)).toContain('Elena Marsh');
    expect(new Set(bare.steps.flatMap((step) => (step.kind === 'call' ? step.secrets.map(([, value]) => value) : []))).size).toBeGreaterThan(5);
  });
});
