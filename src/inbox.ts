import type { Approval, ApprovalRequest, Inbox } from './types.ts';

export function createInbox(): Inbox {
  const open = new Map<string, { request: ApprovalRequest; settle: (approval: Approval) => void }>();
  const listeners = new Set<() => void>();
  let waiting: readonly ApprovalRequest[] = [];

  function changed(): void {
    waiting = Object.freeze([...open.values()].map(({ request }) => request));
    for (const listener of [...listeners]) listener();
  }

  return {
    ask: (request, signal) =>
      new Promise((resolve) => {
        const forget = () => {
          if (!open.delete(request.id)) return;
          try {
            changed();
          } catch {
            // The call is decided already, and a listener that fails here would end the whole program
          }
        };
        signal.addEventListener('abort', forget, { once: true });
        open.set(request.id, { request, settle: resolve });
        changed();
      }),
    get waiting() {
      return waiting;
    },
    answer(id, approval) {
      const question = open.get(id);
      if (!question || Date.now() >= Date.parse(question.request.expiresAt)) return false;
      open.delete(id);
      question.settle(approval);
      changed();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
