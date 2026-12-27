import type { GuardOptions, Limits } from './types.ts';
import { onlyKnown } from './words.ts';

export function checkLimits({ limits = {}, rules }: Pick<GuardOptions, 'limits' | 'rules'>): void {
  onlyKnown('limits', limits, ['calls', 'repeats', 'tools']);
  const unknown = Object.keys(limits.tools ?? {}).find((tool) => !Object.hasOwn(rules, tool));
  if (unknown !== undefined) throw new TypeError(`limits.tools: there is no rule for ${unknown}. Is the name misspelled?`);
  for (const [name, limit] of [['calls', limits.calls], ['repeats', limits.repeats], ...Object.entries(limits.tools ?? {})] as const) {
    if (limit !== undefined && !(Number.isInteger(limit) && limit >= 0)) throw new TypeError(`The limit for ${name} must be a whole number`);
  }
}

/** Counts a call, also one that is refused later. Returns a sentence if it is one too many. */
export type Counter = (tool: string, sameCall: string) => string | undefined;

/** Counts the calls of one run */
export function createCounter({ calls = 50, repeats = 3, tools = {} }: Limits = {}): Counter {
  const counts = new Map<string, number>();
  const add = (what: string) => {
    const count = (counts.get(what) ?? 0) + 1;
    counts.set(what, count);
    return count;
  };

  return (tool, sameCall) => {
    // Checked first: an agent that never stops must not fill the memory with its calls
    if (add('calls') > calls) return `This run has used all of its ${calls} calls`;
    const ofTool = add(`tool ${tool}`);
    const same = add(`same ${sameCall}`);
    const limit = Object.hasOwn(tools, tool) ? tools[tool] : undefined;
    if (limit !== undefined && ofTool > limit) return `${tool} can be called ${times(limit)} in one run`;
    if (same > repeats) return `Exactly this call was already made ${times(repeats)}`;
    return undefined;
  };
}

const times = (count: number) => (count === 1 ? 'once' : `${count} times`);
