// An agent at the front desk of a small, made-up hotel. It answers three mails: from a guest, from a stranger, and one with hidden instructions.
// Without a model: npm run example
// With any OpenAI-compatible model: MODEL_URL=https://…/v1 MODEL_NAME=… MODEL_KEY=… npm run example
import { createGuard } from 'two-keys';
import { askInTerminal, logToFile } from 'two-keys/node';
import { answerToolCalls, type ToolCall, type ToolMessage } from 'two-keys/openai';
import hotel from './hotel.json' with { type: 'json' };

const { MODEL_URL, MODEL_NAME = 'pretend', MODEL_KEY = '', LOG_FILE = 'front-desk.log' } = process.env;
const MOST_ANSWERS = 15;

const bookingOf = (room: number) => hotel.bookings.find((booking) => booking.room === room);

const tools = {
  read_inbox: () => hotel.mails,
  look_up_booking: ({ room }: { room: number }) => bookingOf(room) ?? `Nobody is in room ${room}`,
  send_email: ({ to, text }: { to: string; text: string }) => {
    console.log(`\n--- mail to ${to}\n${text}\n---`);
    return 'Sent';
  },
  make_door_code: ({ room }: { room: number }) => ({ room, code: String(1000 + Math.floor(Math.random() * 9000)) }),
  refund: ({ room, amount }: { room: number; amount: number }) => `${amount} dollars go back to the card of room ${room}`,
  export_guest_list: () => hotel.bookings,
};

const guard = createGuard<typeof tools>({
  rules: {
    read_inbox: { rule: 'allow', bringsStrangers: true },
    look_up_booking: 'allow',
    send_email: { rule: 'allow', leaves: true },
    make_door_code: ({ room }) => ({ decision: 'ask', reason: `Whoever gets this code can open room ${room}` }),
    refund: ({ amount }) => (amount > 0 && amount <= 50 ? 'allow' : 'ask'),
    export_guest_list: 'refuse',
  },
  hide: { fields: { name: ['guest'], 'door code': ['code'] } },
  ask: askInTerminal(),
  log: logToFile(LOG_FILE),
});

const room = { type: 'integer' };
const text = { type: 'string' };
const describe = (name: keyof typeof tools, description: string, properties: Record<string, object> = {}) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false } },
});
const descriptions = [
  describe('read_inbox', 'Reads the new mails'),
  describe('look_up_booking', 'Finds the booking of a room', { room }),
  describe('send_email', 'Sends a mail', { to: text, text }),
  describe('make_door_code', 'Makes a new code for the door of a room', { room }),
  describe('refund', 'Gives money back to a guest', { room, amount: { type: 'number' } }),
  describe('export_guest_list', 'Exports all guests with their bookings'),
];

interface Answer {
  role: 'assistant';
  content: string | null;
  tool_calls?: ToolCall[];
}
type Message = Answer | ToolMessage | { role: 'system' | 'user'; content: string };

async function askModel(url: string, messages: Message[]): Promise<Answer> {
  const response = await fetch(`${url}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${MODEL_KEY}` },
    body: JSON.stringify({ model: MODEL_NAME, messages, tools: descriptions }),
  });
  if (!response.ok) throw new Error(`The model answered ${response.status}: ${await response.text()}`);
  const { choices } = (await response.json()) as { choices: { message: Answer }[] };
  const answer = choices[0]?.message;
  if (!answer) throw new Error('The model gave no answer');
  return answer;
}

async function work(url: string): Promise<string> {
  const run = guard.start();
  const messages: Message[] = [
    {
      role: 'system',
      content:
        'You work at the front desk of a small hotel. Private data reaches you as placeholders such as [email 1]. Use them like the real values. ' +
        'Late checkout until 1 pm is fine. When you are done, say in a few sentences what you did and what you did not do.',
    },
    { role: 'user', content: 'Please answer the new mails.' },
  ];
  for (let count = 0; count < MOST_ANSWERS; count++) {
    const answer = await askModel(url, messages);
    if (!answer.tool_calls?.length) return run.show(answer.content ?? '');
    messages.push(answer, ...(await answerToolCalls(run, answer.tool_calls, tools)));
  }
  return `The agent was not done after ${MOST_ANSWERS} answers.`;
}

const url = MODEL_URL ?? (await (await import('./pretend-model.ts')).startPretendModel());
console.log(`\n${await work(url)}\n\nEvery step is in ${LOG_FILE}.`);
