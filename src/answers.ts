import type { Args, Run, Tools } from './types.ts';
import { guardOf, isNotDone } from './words.ts';

/** Runs one call that a model has asked for and says as text what came out of it */
export async function answerCall(run: Run, tools: Tools, name: string, args: unknown): Promise<{ text: string; done: boolean }> {
  const tool = Object.hasOwn(tools, name) ? tools[name] : undefined;
  const guard = tool && guardOf(tool);
  // Its placeholders, limits and strangers would end up in this run's conversation
  if (guard && guard !== run) throw new TypeError(`${name} is guarded by another run. Give the adapter your plain tools, or the run that protects them`);
  // Tools from run.protect are guarded already. A second time would ask the person twice.
  const result: unknown = tool && guard ? await tool(args) : await run.call(name, args as Args, tool && ((real) => tool.call(tools, real)));
  if (isNotDone(result)) return { text: result.message, done: false };
  return { text: typeof result === 'string' ? result : (JSON.stringify(result) ?? 'Done.'), done: true };
}

/** What is no JSON stays text. The guard refuses it and tells the model. */
export function parseArguments(json: string): unknown {
  // Some servers that speak the language of OpenAI send the arguments as an object
  if (typeof json !== 'string') return json;
  if (json.trim() === '') return {};
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
}
