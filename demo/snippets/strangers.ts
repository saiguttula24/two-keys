// ---
import { createGuard } from 'two-keys';

const guard = createGuard({
  rules: {
    // Brings text in: mails, web pages, files, reviews
    read_mail: { rule: 'allow', bringsStrangers: true },
    // Sends something out: mails, posts, calls to other services
    send_email: { rule: 'allow', leaves: true },
  },
});
