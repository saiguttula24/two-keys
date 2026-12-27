import type { Run, Tools } from 'two-keys';

declare const run: Run;
declare const tools: Tools;
declare const messages: unknown[];
declare const message: { content: { type: string }[] };
// ---
import { answerToolUses } from 'two-keys/anthropic';

const content = await answerToolUses(run, message.content, tools);
messages.push({ role: 'user', content });
