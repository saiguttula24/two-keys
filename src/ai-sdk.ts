import type { Run } from './types.ts';
import { guardOf, isNotDone, markGuarded } from './words.ts';

interface SdkTool {
  execute?: (input: any, options: any) => unknown;
  toModelOutput?: (options: any) => unknown;
}

/**
 * The same tools for generateText and streamText, guarded. They return what your tool returns, or a NotDone (see isNotDone).
 * A tool without `execute` runs somewhere else, where the guard cannot see it. Add such tools yourself, next to the guarded ones.
 */
export function protectTools<T extends Record<string, SdkTool>>(run: Run, tools: T): T {
  const guarded = Object.entries(tools).map(([name, tool]) => {
    const { execute, toModelOutput } = tool;
    if (!execute) throw new TypeError(`The tool ${name} has no execute function, so the guard cannot check it`);
    if (guardOf(execute) === run) return [name, tool];
    return [name, {
      ...tool,
      execute: markGuarded((input: any, options: unknown) => run.call(name, input, async (args) => lastPart(await execute.call(tool, args, options))), run),
      ...(toModelOutput && { toModelOutput: (result: any) => (isNotDone(result.output) ? { type: 'text', value: result.output.message } : toModelOutput(result)) }),
    }];
  });
  return Object.fromEntries(guarded);
}

/** A tool can report its progress step by step. The guard checks the final result, and nothing goes out before. */
async function lastPart(output: unknown): Promise<unknown> {
  if (typeof output !== 'object' || output === null || !(Symbol.asyncIterator in output)) return output;
  let last: unknown;
  for await (const part of output as AsyncIterable<unknown>) last = part;
  return last;
}
