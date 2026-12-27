import type { ApprovalRequest, GuardOptions } from 'two-keys';

declare const rules: GuardOptions['rules'];
declare const request: ApprovalRequest;
declare function show(requests: readonly ApprovalRequest[]): void;
// ---
import { createGuard, createInbox } from 'two-keys';

const inbox = createInbox();
const guard = createGuard({ rules, ask: inbox.ask });

// Show the waiting requests where your people are
inbox.subscribe(() => show(inbox.waiting));

// Later, when somebody has decided
inbox.answer(request.id, { approved: true, by: 'Sai' });
