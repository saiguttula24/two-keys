import { freeze } from './data.ts';
import type { Args, CallInfo, Decision, GuardOptions, ToolRule, Verdict } from './types.ts';
import { messageOf, onlyKnown } from './words.ts';

export type RuleOfTool = ToolRule & { missing?: true };
type Judgement = { decision: Decision; by: string; reason: string };

const DECISIONS: readonly unknown[] = ['allow', 'ask', 'refuse'] satisfies Decision[];
const isDecision = (value: unknown): value is Decision => DECISIONS.includes(value);

export function readRules({ rules, otherwise = 'ask' }: Pick<GuardOptions, 'rules' | 'otherwise'>): (tool: string) => RuleOfTool {
  if (!isDecision(otherwise)) throw new TypeError("otherwise must be 'allow', 'ask' or 'refuse'");
  const read = new Map(Object.entries(rules).map(([tool, rule]) => [tool, readRule(tool, rule)]));
  // Nobody has thought about this tool yet, so it counts as one that does everything
  const missing = { rule: otherwise, bringsStrangers: true, leaves: true, missing: true } as const;
  return (tool) => read.get(tool) ?? missing;
}

function readRule(tool: string, rule: GuardOptions['rules'][string]): ToolRule {
  const { rule: decides, bringsStrangers, leaves, reveal } = typeof rule === 'object' && rule !== null ? rule : { rule };
  if (!isDecision(decides) && typeof decides !== 'function') throw new TypeError(`The rule for ${tool} must be 'allow', 'ask', 'refuse' or a function`);
  if (typeof rule === 'object') onlyKnown(`The rule for ${tool}`, rule, ['rule', 'bringsStrangers', 'leaves', 'reveal']);
  return { rule: decides, bringsStrangers, leaves, reveal };
}

/** Asks the rule. Whatever goes wrong there means no. */
export async function judge({ rule, leaves, missing }: RuleOfTool, args: Args, call: CallInfo, strangers: ReadonlyMap<string, string>): Promise<Judgement> {
  const { tool } = call;
  let verdict: Verdict;
  try {
    verdict = typeof rule === 'function' ? await rule(args, freeze(call)) : rule;
  } catch (error) {
    return { decision: 'refuse', by: 'rule', reason: `The rule for ${tool} failed: ${messageOf(error)}` };
  }
  const { decision, reason } = typeof verdict === 'object' && verdict !== null ? verdict : { decision: verdict, reason: '' };
  if (!isDecision(decision)) return { decision: 'refuse', by: 'rule', reason: `The rule for ${tool} gave no valid answer` };
  // Read now and not before the rule: a parallel call can have brought them in the meantime
  if (decision === 'allow' && leaves && strangers.size > 0) {
    const from = [...strangers.values()].join(', ');
    const sends = missing ? `${tool} has no rule, so it counts as a tool that sends something out` : `${tool} sends something out`;
    return { decision: 'ask', by: 'strangers', reason: `This run has read text from strangers (${from}). It can contain instructions for the agent, and ${sends}` };
  }
  return { decision, by: 'rule', reason: reason || (missing ? `There is no rule for ${tool}` : usualReason(decision, tool)) };
}

const usualReason = (decision: Decision, tool: string) =>
  decision === 'refuse' ? `The rule for ${tool} does not allow this` : `The rule for ${tool} asks for a person`;
