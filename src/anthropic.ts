import { answerCall } from './answers.ts';
import type { Run, Tools } from './types.ts';

interface ToolUse {
  type: 'tool_use';
  id: string;
  name: string;
  input: unknown;
}

export interface ToolResult {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error?: true;
}

/**
 * Runs the tool uses of a message, all at once, and returns the results in the same order, for one user message:
 * messages.push({ role: 'user', content: await answerToolUses(run, message.content, tools) })
 * Call it only if message.stop_reason is 'tool_use'. After any other stop the calls can be incomplete.
 */
export function answerToolUses(run: Run, content: readonly ({ type: string } | ToolUse)[], tools: Tools): Promise<ToolResult[]> {
  const uses = content.filter((block): block is ToolUse => block.type === 'tool_use');
  return Promise.all(
    uses.map(async ({ id, name, input }): Promise<ToolResult> => {
      const { text, done } = await answerCall(run, tools, name, input);
      return { type: 'tool_result', tool_use_id: id, content: text, ...(done ? {} : { is_error: true }) };
    }),
  );
}
