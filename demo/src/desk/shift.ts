import { createGuard, createInbox, type ApprovalRequest, type Args, type Inbox, type LogEntry, type Run } from 'two-keys';
import { scripts, type Model } from './agent.ts';
import { openHotel, type Effects, type ToolName, type Tools } from './hotel.ts';
import { hide, rules } from './rules.ts';

export interface MailStep { kind: 'mail'; number: number }
export interface SayStep { kind: 'say'; text: string }
export interface CallStep {
  kind: 'call';
  tool: ToolName;
  /** The arguments as the model wrote them */
  wrote: Args;
  /** The arguments as the tool got them. Missing when the call did not run. */
  got?: Args;
  returned?: unknown;
  /** What came back to the model: the result, or why the call did not happen */
  read?: unknown;
  /** The lines of the log about this call */
  entries: LogEntry[];
  request?: ApprovalRequest;
  /** Every placeholder in this call with the value behind it */
  secrets: Array<[placeholder: string, value: string]>;
}
export type Step = MailStep | SayStep | CallStep;

/** A moment at which the page may wait, so a visitor can follow */
export type Beat = 'mail' | 'say' | 'call' | 'check';

export interface ShiftOptions {
  pace?: (beat: Beat) => Promise<void>;
  onChange?: () => void;
}

export interface Shift {
  readonly steps: readonly Step[];
  readonly log: readonly LogEntry[];
  readonly effects: Effects;
  /** Resolves when all mails are answered */
  readonly finished: Promise<void>;
}

export interface GuardedShift extends Shift {
  readonly inbox: Inbox;
  /** Ends the shift early. Whatever waits is answered with no. */
  stop(): void;
}

class Stopped extends Error {}

const PLACEHOLDER = /\[[a-z_]+ \d+\]/g;

function secretsIn(run: Run, ...values: unknown[]): CallStep['secrets'] {
  const found = new Set(JSON.stringify(values).match(PLACEHOLDER));
  return [...found].map((p): [string, string] => [p, run.show(p)]).filter(([p, value]) => p !== value);
}

function transcript({ pace, onChange }: ShiftOptions) {
  let stopped = false;
  const steps: Step[] = [];
  const changed = () => { if (!stopped) onChange?.(); };
  const beat = async (kind: Beat) => {
    // A stopped run must not ask for time: the next run already waits for the same button
    if (stopped) throw new Stopped();
    await pace?.(kind);
    if (stopped) throw new Stopped();
  };
  const add = async <S extends Step>(kind: Beat, step: S): Promise<S> => {
    await beat(kind);
    steps.push(step);
    changed();
    return step;
  };
  return { steps, changed, beat, add, stop: () => { stopped = true; } };
}
type Transcript = ReturnType<typeof transcript>;

async function work(page: Transcript, modelFor: (mail: number) => Model): Promise<void> {
  try {
    for (const [index, script] of scripts.entries()) {
      await page.add('mail', { kind: 'mail', number: index + 1 });
      await script(modelFor(index + 1));
    }
    page.changed();
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
  }
}

const newCall = (tool: ToolName, wrote: Args): CallStep => ({ kind: 'call', tool, wrote, entries: [], secrets: [] });

/** The three mails, answered through the guard. Every mail is a run of its own. */
export function startShift(options: ShiftOptions = {}): GuardedShift {
  const { tools, effects } = openHotel();
  const page = transcript(options);
  const log: LogEntry[] = [];
  const inbox = createInbox();
  const steps = new Map<string, CallStep>();
  let current: CallStep | undefined;

  const guard = createGuard<Tools>({
    rules,
    hide,
    ask: inbox.ask,
    log(entry) {
      log.push(entry);
      if (entry.call && current && !steps.has(entry.call)) steps.set(entry.call, current);
      if (entry.call) steps.get(entry.call)?.entries.push(entry);
      page.changed();
    },
  });
  inbox.subscribe(() => {
    const request = inbox.waiting[0];
    if (request && current) current.request = request;
    page.changed();
  });

  const modelFor = (mail: number): Model => {
    const run = guard.start(`mail-${mail}`);
    return {
      say: async (text) => void (await page.add('say', { kind: 'say', text })),
      async call(tool, args) {
        const step = await page.add('call', { ...newCall(tool, args), secrets: secretsIn(run, args) });
        current = step;
        await page.beat('check');
        step.read = await run.call(tool, args, (real: Args) => {
          step.got = structuredClone(real);
          step.returned = (tools[tool] as (args: Args) => unknown)(real);
          return step.returned;
        });
        step.secrets = secretsIn(run, step.wrote, step.read);
        current = undefined;
        page.changed();
        return step.read as never;
      },
    };
  };

  return {
    steps: page.steps,
    log,
    effects,
    inbox,
    finished: work(page, modelFor),
    stop() {
      page.stop();
      for (const { id } of [...inbox.waiting]) inbox.answer(id, { approved: false, by: 'nobody', reason: 'The visitor started again.' });
    },
  };
}

/** The same script with nothing between the model and the tools */
export function startBareShift(): Shift {
  const { tools, effects } = openHotel();
  const page = transcript({});
  // Only here to find the private data that the model got to read
  const allowed = Object.fromEntries(Object.keys(tools).map((name) => [name, 'allow' as const]));
  const finder = createGuard({ rules: allowed, hide });

  const modelFor = (mail: number): Model => {
    const find = finder.start(`mail-${mail}`);
    return {
      say: async (text) => void (await page.add('say', { kind: 'say', text })),
      async call(tool, args) {
        const step = await page.add('call', newCall(tool, args));
        step.got = args;
        step.returned = step.read = (tools[tool] as (args: Args) => unknown)(args);
        step.secrets = secretsIn(find, await find.call(tool, args, () => step.returned), find.hide(JSON.stringify(args)));
        return step.read as never;
      },
    };
  };
  return { steps: page.steps, log: [], effects, finished: work(page, modelFor) };
}
