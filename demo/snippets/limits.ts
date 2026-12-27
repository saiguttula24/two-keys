// ---
import { createGuard } from 'two-keys';

const guard = createGuard({
  rules: { send_email: 'ask' },
  // Without this: 50 calls in a run, the same call 3 times
  limits: { calls: 30, repeats: 2, tools: { send_email: 5 } },
});
