import type { ApprovalRequest } from 'two-keys';
import { DIAL, mountKey } from './key.ts';
import { escape, fields, sentence } from './show.ts';
import { signMark } from './signs.ts';

/** How long the turned key stays to be seen before the work goes on */
const AFTER_THE_CLICK = 420;

const FRAME =
  `<h2 id="lock-title">Your key</h2>` +
  `<div class="lock-parts">` +
  `<p class="lock-state" data-when="idle"></p>` +
  `<div class="question" data-when="asked" tabindex="0" role="group" aria-label="The call that waits for you">` +
  `<p class="lock-why"></p>` +
  `<p class="lock-lead">Turn your key, and exactly this runs:</p>` +
  `<div class="order"></div>` +
  `</div>` +
  DIAL +
  `<ul class="legend" data-when="idle">` +
  `<li>${signMark('open')}<span>The key is turned. A rule allowed the call.</span></li>` +
  `<li>${signMark('waiting')}<span>One key is in. The second hole is yours.</span></li>` +
  `<li>${signMark('plate')}<span>A plate is screwed on. The call never runs.</span></li>` +
  `</ul>` +
  `<div class="answers" data-when="asked">` +
  `<button type="button" class="answer no" data-turn="-1">${signMark('plate', true)}<span>Refuse</span></button>` +
  `<button type="button" class="answer yes" data-turn="1"><span>Approve</span>${signMark('open', true)}</button>` +
  `</div>` +
  `<p class="lock-hint" data-when="asked"></p>` +
  `</div>`;

export interface Lock {
  /** Shows the request that waits. Without one, says what else is going on. */
  show(request: ApprovalRequest | undefined, state: string): void;
}

const clock = (time: string) => new Date(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const facts = ({ carries }: ApprovalRequest) => (carries.length ? ` Private data in it: ${carries.join(', ')}.` : '');

/** Strangers' text in the run matters for every decision. When the package asks because of it, its reason names the tools already. */
function fromOutside({ reason, strangers }: ApprovalRequest): string {
  const unnamed = strangers.filter((tool) => !reason.includes(tool));
  return unnamed.length ? ` This run has read text from strangers (${unnamed.join(', ')}).` : '';
}

export function mountLock(root: HTMLElement, answer: (request: ApprovalRequest, approved: boolean) => void): Lock {
  root.innerHTML = FRAME;
  const part = <E extends Element = HTMLElement>(selector: string) => root.querySelector<E>(selector)!;
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('.answer')];
  let waiting: ApprovalRequest | undefined;

  const key = mountKey(part<SVGSVGElement>('.dial'), (dir) => {
    const request = waiting;
    if (!request) return;
    root.dataset.turned = dir > 0 ? 'yes' : 'no';
    navigator.vibrate?.(12);
    for (const button of buttons) button.disabled = true;
    root.focus({ preventScroll: true });
    setTimeout(() => answer(request, dir > 0), AFTER_THE_CLICK);
  });

  for (const button of buttons) {
    const dir = button.dataset.turn === '1' ? 1 : -1;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      key.hold(dir);
    });
    for (const end of ['pointerup', 'pointercancel'] as const) button.addEventListener(end, () => key.release() || explainHolding());
    button.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) key.turn(dir);
    });
    // Screen readers and voice control click without a pointer
    button.addEventListener('click', (event) => {
      if (event.detail === 0) key.turn(dir);
    });
    button.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  /** For everybody who clicks a button and wonders why nothing happens */
  function explainHolding(): void {
    part('.lock-hint').textContent = 'Keep the button pressed until the key has turned.';
    root.dataset.short = '';
  }

  function showRequest(request: ApprovalRequest): void {
    part('.order').innerHTML = `<p class="order-tool">${escape(request.tool)}</p>${fields(request.args)}`;
    part('.lock-why').innerHTML = `<b>Why you are asked.</b> ${escape(sentence(request.reason))}${escape(fromOutside(request))}${escape(facts(request))}`;
    part('.lock-hint').textContent = `Hold a button or drag the key. No answer by ${clock(request.expiresAt)} counts as no.`;
    for (const button of buttons) button.disabled = false;
  }

  function change(request: ApprovalRequest | undefined): void {
    waiting = request;
    root.classList.toggle('asking', request !== undefined);
    for (const node of root.querySelectorAll<HTMLElement>('[data-when]')) node.hidden = (node.dataset.when === 'asked') !== (request !== undefined);
    delete root.dataset.turned;
    delete root.dataset.short;
    key.reset();
    if (request) showRequest(request);
  }
  change(undefined);

  return {
    show(request, state) {
      part('.lock-state').textContent = state;
      if (request?.id !== waiting?.id) change(request);
    },
  };
}
