import type { Run, Tools } from 'two-keys';

declare const run: Run;
declare const tools: Tools;
declare const messages: unknown[];
declare const message: { tool_calls?: { id: string; function: { name: string; arguments: string } }[] };
// ---
import { answerToolCalls } from 'two-keys/openai';

const answers = await answerToolCalls(run, message.tool_calls, tools);
messages.push(message, ...answers);
