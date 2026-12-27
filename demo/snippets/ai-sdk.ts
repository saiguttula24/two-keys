import type { Run } from 'two-keys';

declare const run: Run;
declare const model: unknown;
declare const prompt: string;
declare const tools: Record<string, { execute: (input: unknown) => unknown }>;
declare function generateText(options: { model: unknown; tools: object; prompt: string }): Promise<unknown>;
// ---
import { protectTools } from 'two-keys/ai-sdk';

await generateText({ model, tools: protectTools(run, tools), prompt });
