import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './style.css';
import { privateValues } from './desk/hotel.ts';
import { fateOf, modelReads, outcomeOf } from './desk/reading.ts';
import { startBareShift, startShift, type Beat, type CallStep, type GuardedShift } from './desk/shift.ts';
import { addCopyButtons } from './page/copy.ts';
import { comparison, story } from './page/ending.ts';
import { mountLock } from './page/lock.ts';
import { mountLogbook } from './page/logbook.ts';
import { element, fill, sentence } from './page/show.ts';
import { signMark } from './page/signs.ts';
import { fateInWords, mountTape } from './page/tape.ts';

type Speed = 'normal' | 'fast' | 'steps';

const PAUSE: Record<Beat, number> = { mail: 700, say: 850, call: 800, check: 450 };
const FAST = 0.25;

const find = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector)!;
const desk = find('.desk');
const stage = find('.stage');
const controls = find('.controls');
const lockPanel = find('.lock');
const ending = find('.ending');
const next = find<HTMLButtonElement>('[data-do=next]');
const calm = find('[data-say=calm]');
const loud = find('[data-say=loud]');

const tape = mountTape(find<HTMLOListElement>('.steps'), true);
const logbook = mountLogbook(find('.logbook'));
const lock = mountLock(lockPanel, (request, approved) => shift.inbox.answer(request.id, { approved, by: 'you' }));
const reminder = element('button', 'reminder', `${signMark('waiting')}<span>A call waits for your key</span>`);

const bare = startBareShift();
let shift: GuardedShift;
let finished = false;
let speed: Speed = 'normal';
/** In step mode: lets the agent take its next step */
let go: (() => void) | undefined;
let asked: string | undefined;
let told = 0;
let lockInView = true;
let drawing = false;
/** Until the first question the page stays where it is, so that everybody can read how it begins */
let isFollowing = false;

const smooth = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth');

function pace(beat: Beat): Promise<void> {
  return new Promise((resolve) => {
    if (speed === 'steps' && beat !== 'check') {
      go = resolve;
      draw();
      return;
    }
    setTimeout(resolve, PAUSE[beat] * (speed === 'fast' ? FAST : 1));
  });
}

function start(): void {
  shift?.stop();
  tape.clear();
  logbook.reset();
  finished = false;
  go = asked = undefined;
  told = 0;
  ending.hidden = true;
  const mine = (shift = startShift({ pace, onChange: draw }));
  void mine.finished.then(() => {
    if (mine !== shift) return;
    finished = true;
    draw();
  });
  draw();
}

/** Many changes in a row are drawn once */
function draw(): void {
  if (drawing) return;
  drawing = true;
  queueMicrotask(() => {
    drawing = false;
    drawNow();
  });
}

const inView = (node: Element): boolean => {
  const { top, bottom } = node.getBoundingClientRect();
  return top < innerHeight && bottom > 0;
};

/** Until when a scroll of ours is still on its way. The page is not at its goal then, but the visitor is still with us. */
let onTheWay = 0;
for (const sign of ['wheel', 'touchmove', 'keydown'] as const) addEventListener(sign, () => (onTheWay = 0), { passive: true });

function bring(node: Element | null | undefined, block: ScrollLogicalPosition = 'nearest'): void {
  onTheWay = performance.now() + 900;
  node?.scrollIntoView({ block, behavior: smooth() });
}

/** The visitor watches the newest row or the lock, or is still at the top of the page */
const watching = (): boolean =>
  scrollY < 4 || performance.now() < onTheWay || inView(lockPanel) || inView(find('.steps').lastElementChild ?? stage);

function drawNow(): void {
  const follow = watching();
  const added = tape.draw(shift.steps);
  const [request] = shift.inbox.waiting;
  lock.show(request, lockState());
  logbook.draw(shift.log);
  drawEnding();
  drawComparison();
  next.disabled = !go;
  tellScreenReaders();
  if (request?.id !== asked) {
    asked = request?.id;
    if (request) {
      isFollowing = true;
      bringLock(follow);
    }
  } else if (isFollowing && follow && (added || !request)) {
    bring(finished ? ending : find('.steps').lastElementChild);
  }
  showReminder();
}

function lockState(): string {
  if (finished) return 'All three mails are done. Nothing waits for you.';
  if (go) return 'Nothing waits for you. The agent takes its next step when you say so.';
  return 'Nothing waits for you. The agent is working.';
}

function bringLock(follow: boolean): void {
  if (follow) bring(lockPanel, lockPanel.offsetHeight > innerHeight ? 'end' : 'nearest');
  const elsewhere = document.activeElement !== document.body && !desk.contains(document.activeElement);
  if (!elsewhere) lockPanel.focus({ preventScroll: true });
}

function showReminder(): void {
  reminder.hidden = shift.inbox.waiting.length === 0 || lockInView;
}

function tellScreenReaders(): void {
  const news: string[] = [];
  for (const step of shift.steps.slice(told)) {
    if (step.kind === 'mail') news.push(`Mail ${step.number} of 3.`);
    if (step.kind === 'call' && step.read === undefined) break;
    if (step.kind === 'call') news.push(`${step.tool}: ${fateInWords(fateOf(step))}.`);
    told++;
  }
  if (news.length) calm.textContent = news.join(' ');
  const [request] = shift.inbox.waiting;
  const question = request ? `A call waits for your key: ${request.tool}. ${sentence(request.reason)}` : '';
  if (loud.textContent !== question) loud.textContent = question;
}

function modelSawPrivateData(): boolean {
  const read = modelReads(shift.steps);
  return privateValues.some((value) => read.includes(value));
}

function drawEnding(): void {
  if (!finished) return;
  const sentences = story(outcomeOf(shift.effects), modelSawPrivateData());
  fill(ending, `<h3>What happened</h3>${sentences.map(({ sign, text }) => `<div class="outcome">${signMark(sign)}<p>${text}</p></div>`).join('')}<p class="ending-next"><button type="button" class="button" data-do="again">Start again and decide differently</button> <a href="#without">See the same mails without the guard</a></p>`);
  ending.hidden = false;
}

function drawComparison(): void {
  const secrets = new Set(bare.steps.filter((step): step is CallStep => step.kind === 'call').flatMap((step) => step.secrets.map(([, value]) => value)));
  const mine = finished ? outcomeOf(shift.effects) : undefined;
  fill(find('.compare-table'), comparison({ mine, bare: outcomeOf(bare.effects), bareSecrets: secrets.size, modelSawPrivateData: modelSawPrivateData() }));
}

function mountComparison(): void {
  find('.compare').innerHTML =
    `<div class="compare-table"></div>` +
    `<details class="bare"><summary>Show every call of the run without the guard</summary><div class="tape"><div class="heads" aria-hidden="true"><p>What the model sees</p><p>What the tools get</p></div><ol class="steps"></ol></div></details>`;
  const details = find<HTMLDetailsElement>('.bare');
  details.addEventListener('toggle', () => mountTape(details.querySelector('ol')!, false).draw(bare.steps), { once: true });
}

function mountControls(): void {
  document.addEventListener('click', (event) => {
    if ((event.target as Element).closest('[data-do=again]')) {
      start();
      stage.scrollIntoView({ block: 'nearest', behavior: smooth() });
      find('[data-do=again]').focus({ preventScroll: true });
    }
  });
  next.addEventListener('click', () => {
    const step = go;
    go = undefined;
    step?.();
  });
  controls.addEventListener('change', (event) => {
    speed = (event.target as HTMLInputElement).value as Speed;
    next.hidden = speed !== 'steps';
    if (speed !== 'steps') next.click();
    draw();
  });
  reminder.type = 'button';
  reminder.hidden = true;
  reminder.addEventListener('click', () => {
    lockPanel.scrollIntoView({ block: 'center', behavior: smooth() });
    lockPanel.focus({ preventScroll: true });
  });
  document.body.append(reminder);
  new IntersectionObserver(([entry]) => {
    lockInView = entry?.isIntersecting ?? true;
    showReminder();
  }, { threshold: 0.35 }).observe(lockPanel);
}

await bare.finished;
mountComparison();
mountControls();
addCopyButtons(document.querySelectorAll('.docs pre'));
start();
