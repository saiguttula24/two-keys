// ---
import { createGuard } from 'two-keys';

const guard = createGuard({
  rules: {
    look_up_booking: 'allow',
    // Gets real mail addresses. All else stays a placeholder.
    send_email: { rule: 'ask', leaves: true, reveal: ['email'] },
  },
  hide: { fields: { name: ['guest', 'sender'] } },
});
const run = guard.start();

// '[name 1]'
run.keep('name', 'Elena Marsh');
// '[name 1], [phone 1]'
run.hide('Elena Marsh, +44 20 7946 0321');
// 'Dear Elena Marsh'
run.show('Dear [name 1]');
