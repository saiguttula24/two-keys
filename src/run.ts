import { askPerson } from './ask.ts';
import { canonical, copyArguments, copyResult, freeze, isPlainObject } from './data.ts';
import type { Counter } from './limits.ts';
import { type LogStep, writeLog } from './log.ts';
import { judge, type RuleOfTool } from './rules.ts';
import type { Args, Ask, Log, LogEvent, NotDone, PrivateKind, Run, Tools } from './types.ts';
import type { Vault } from './vault.ts';
import { guardOf, isNotDone, markGuarded, messageOf, notDone } from './words.ts';

const GIVE_UP = 'Do not try to reach the same in another way. Tell the user what was not done and why.';
const CORRECT_IT = 'Correct it and call the tool again.';
const LONGEST_ERROR = 500;

interface Setup {
  id: string;
  ruleOf: (tool: string) => RuleOfTool;
  vault: Vault;
  count: Counter;
  ask: Ask | undefined;
  patience: number;
  log: Log | undefined;
}

interface Call {
  id: string;
  tool: string;
  rule: RuleOfTool;
  /** Writes a line into the log. Rejects if the log cannot keep it. */
  note: (event: LogEvent, more: Partial<LogStep>) => Promise<void>;
}

export function createRun({ id, ruleOf, vault, count, ask, patience, log }: Setup): Run {
  /** Where text from strangers came in, and how the reason for a person names that place */
  const strangers = new Map<string, string>();
  const denied = new Set<string>();

  async function call(tool: string, input: unknown, execute: ((args: any) => unknown) | undefined): Promise<unknown> {
    const callId = crypto.randomUUID();
    const rule = ruleOf(tool);
    // A name that the model made up can be private. One with a rule is yours, and no private value may hide in the log which tool ran.
    const step = { run: id, call: callId, tool: rule.missing ? vault.mask(tool) : tool };
    const note: Call['note'] = async (event, more) => {
      if (log) await writeLog(log, { ...step, event, ...more });
    };
    const thisCall: Call = { id: callId, tool, rule, note };
    let args: Args | NotDone;
    try {
      args = await check(thisCall, input, execute !== undefined);
    } catch (error) {
      return notDone(`The guard could not check this call or write it down, so it did not run: ${vault.mask(messageOf(error))}`, GIVE_UP);
    }
    return isNotDone(args) ? args : perform(thisCall, () => execute?.(args));
  }

  /** Returns the arguments that may run now, once, or why the call must not run */
  async function check({ id: callId, tool, rule, note }: Call, input: unknown, exists: boolean): Promise<Args | NotDone> {
    const { args, masked, carries, problem } = readArguments(vault, input, rule.reveal);
    const refuse = async (by: string, why: string, advice = GIVE_UP) => {
      const reason = vault.mask(why);
      await note('refused', { args: masked, by, reason });
      return notDone(`${by === 'guard' ? 'Not done' : 'Not allowed'}: ${reason}`, advice);
    };

    const sameCall = `${JSON.stringify(tool)} ${problem ?? canonical(args)}`;
    const tooMany = count(tool, sameCall);
    if (tooMany) return refuse('limit', tooMany);
    if (problem) return refuse('guard', problem, CORRECT_IT);
    if (!exists) return refuse('guard', `There is no tool called ${tool}`, 'Use only the tools that you were given.');

    const { decision, by, reason } = await judge(rule, args, { tool, carries, strangers: [...strangers.keys()] }, strangers);
    if (decision === 'refuse') return refuse(by, reason);
    if (decision === 'allow') {
      await note('started', { args: masked, by });
      return args;
    }

    await note('asked', { args: masked, by, reason: vault.mask(reason) });
    const again = denied.has(sameCall) ? '. A person has already said no to exactly this call' : '';
    const facts = { id: callId, run: id, tool, args, reason: reason + again, carries, leaves: rule.leaves ?? false, strangers: [...strangers.keys()] };
    const answer = await askPerson(ask, facts, patience);
    if (answer.approved) {
      await note('approved', { by: answer.by });
      await note('started', { args: masked, by: answer.by });
      return args;
    }
    const why = answer.reason && vault.mask(answer.reason);
    await note('denied', { by: answer.by, reason: why });
    if (answer.by === 'nobody') return notDone(`Not done: ${why || 'Nobody decided'}`, GIVE_UP);
    denied.add(sameCall);
    return notDone(why ? `A person said no: ${why}` : 'A person said no', GIVE_UP);
  }

  async function perform({ tool, rule, note }: Call, execute: () => unknown): Promise<unknown> {
    const began = performance.now();
    // The line 'started' is there. If this one cannot be written, the tool has run all the same.
    const end = (event: LogEvent, reason?: string) => note(event, { reason, took: Math.round(performance.now() - began) }).catch(() => {});
    let result: unknown;
    try {
      result = await execute();
    } catch (error) {
      const message = String(vault.hide(messageOf(error))).slice(0, LONGEST_ERROR);
      await end('failed', message);
      return notDone(`${tool} failed: ${message}`);
    } finally {
      if (rule.bringsStrangers) strangers.set(tool, rule.missing ? `${tool}, which counts because it has no rule` : tool);
    }
    try {
      const safe = vault.hide(copyResult(result));
      await end('ran');
      return safe;
    } catch {
      await end('ran', 'The result could not be read');
      return notDone(`${tool} ran, but its result could not be read`, 'Do not call it again. Tell the user.');
    }
  }

  const run: Run = {
    id,
    call: call as Run['call'],
    protect<T extends Tools>(tools: T) {
      const guard = (name: string, tool: Tools[string]) => markGuarded((input: unknown) => call(name, input, (args) => tool.call(tools, args)), run);
      // A second guard around a tool would count every call twice and ask the person twice
      const guarded = Object.entries(tools).map(([name, tool]) => [name, guardOf(tool) === run ? tool : guard(name, tool)]);
      return Object.fromEntries(guarded);
    },
    hide(text, stranger) {
      if (stranger !== undefined) strangers.set(stranger, stranger);
      return String(vault.hide(text));
    },
    show: (text) => String(vault.showData(text).data),
    keep: vault.keep,
  };
  return run;
}

interface Reading {
  /** With the real values, frozen */
  args: Args;
  /** The same for the log */
  masked?: Args;
  carries: PrivateKind[];
  problem?: string;
}

function readArguments(vault: Vault, input: unknown, reveal: PrivateKind[] | undefined): Reading {
  try {
    const written = copyArguments(input ?? {});
    if (!isPlainObject(written)) throw new TypeError('The arguments must be a JSON object');
    const mayGet = (kind: PrivateKind) => !reveal || reveal.includes(kind);
    // A private value that the model wrote itself is held back like a placeholder
    const allowed = reveal ? vault.maskData(written, (kind) => !mayGet(kind)).data : written;
    const { data, kinds, unknown } = vault.showData(allowed, reveal);
    if (unknown.length > 0) throw new TypeError(`There is no ${unknown.join(' or ')}. Use only placeholders that you have read, written exactly like that`);
    const masked = vault.maskData(written);
    const carries = new Set([...kinds, ...[...masked.kinds].filter(mayGet)]);
    return {
      // Checked again, because a private value can be the name of a field
      args: freeze(copyArguments(data)) as Args,
      masked: freeze(vault.showData(masked.data, []).data) as Args,
      carries: [...carries],
    };
  } catch (error) {
    return { args: {}, carries: [], problem: messageOf(error) };
  }
}
