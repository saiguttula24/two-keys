import { answerCall, parseArguments } from './answers.ts';
import type { Run, Tools } from './types.ts';

/** A tool call in a message of the Chat Completions API */
export interface ToolCall {
  id: string;
  function?: { name: string; arguments: string };
  custom?: { name: string; input: string };
}

export interface ToolMessage {
  role: 'tool';
  tool_call_id: string;
  content: string;
}

/**
 * Runs the tool calls of a message, all at once, and returns the answers in the same order:
 * messages.push(message, ...(await answerToolCalls(run, message.tool_calls, tools)))
 * A custom tool gets its text as { input }.
 */
export function answerToolCalls(run: Run, calls: readonly ToolCall[] | null | undefined, tools: Tools): Promise<ToolMessage[]> {
  const answers = (calls ?? []).map(async (call): Promise<ToolMessage> => {
    const args = call.function ? parseArguments(call.function.arguments) : { input: call.custom?.input };
    const { text } = await answerCall(run, tools, call.function?.name ?? call.custom?.name ?? '', args);
    return { role: 'tool', tool_call_id: call.id, content: text };
  });
  return Promise.all(answers);
}

/** A tool call in the output of the Responses API */
interface FunctionCall {
  type: 'function_call';
  call_id: string;
  name: string;
  arguments: string;
}

export interface FunctionCallOutput {
  type: 'function_call_output';
  call_id: string;
  output: string;
}

/**
 * The same for the Responses API:
 * input.push(...response.output, ...(await answerFunctionCalls(run, response.output, tools)))
 */
export function answerFunctionCalls(run: Run, output: readonly ({ type: string } | FunctionCall)[], tools: Tools): Promise<FunctionCallOutput[]> {
  const calls = output.filter((item): item is FunctionCall => item.type === 'function_call');
  return Promise.all(
    calls.map(async ({ call_id, name, arguments: json }) => {
      const { text } = await answerCall(run, tools, name, parseArguments(json));
      return { type: 'function_call_output', call_id, output: text };
    }),
  );
}
