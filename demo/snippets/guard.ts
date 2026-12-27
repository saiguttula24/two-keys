declare const tools: {
  read_inbox(args: object): unknown;
  look_up_booking(args: { room: number }): unknown;
  send_email(args: { to: string; body: string }): unknown;
  refund(args: { amount: number }): unknown;
  export_guest_list(args: object): unknown;
};
// ---
import { createGuard } from 'two-keys';
import { askInTerminal, logToFile } from 'two-keys/node';

// tools: the functions your agent may call, by name
const guard = createGuard<typeof tools>({
  rules: {
    read_inbox: { rule: 'allow', bringsStrangers: true },
    look_up_booking: 'allow',
    send_email: { rule: 'allow', leaves: true },
    refund: ({ amount }) =>
      amount > 0 && amount <= 50 ? 'allow' : 'ask',
    export_guest_list: 'refuse',
  },
  hide: { fields: { name: ['guest'] } },
  ask: askInTerminal(),
  log: logToFile('agent-log.jsonl'),
});

// One run for every task or conversation
const run = guard.start();
const guarded = run.protect(tools);

// Runs
await guarded.refund({ amount: 20 });
// Waits for a person
await guarded.refund({ amount: 500 });
