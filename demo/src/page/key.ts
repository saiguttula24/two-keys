/** Where the centre of the lock lies in the drawing, as a share of its width and height */
const CENTRE = { x: 164 / 328, y: 160 / 212 };
const STOP = 90;
const HOLD_TIME = 650;
/** Released beyond this angle, the key falls into the stop by itself */
const TIPS_OVER = 55;
const STIFFNESS = 210;
const DAMPING = 23;

export const DIAL =
  `<svg class="dial" viewBox="-4 0 328 212" aria-hidden="true" focusable="false">` +
  `<path class="dial-way" d="M37 160A123 123 0 0 1 283 160"/>` +
  `<circle class="dial-stop" cx="37" cy="160" r="38"/><circle class="dial-stop" cx="283" cy="160" r="38"/>` +
  `<circle class="dial-face" cx="160" cy="160" r="46"/>` +
  `<g transform="translate(160 160)"><g class="key">` +
  `<path class="dial-hole" d="M-7.5 2a15 15 0 1 1 15 0L14 32h-28z"/>` +
  `<g class="key-body">` +
  `<path class="key-metal" fill-rule="evenodd" d="M0-4-12-18V-80h-8v-11h9A34 34 0 1 1 11-91h9v11h-8v10l-6 6v8l6 6v6l-8 7v7l8 7v5zM0-143a10.5 10.5 0 1 0 0 21a10.5 10.5 0 0 0 0-21z"/>` +
  `<path class="key-groove" d="M-4.5-76V-25"/>` +
  `</g>` +
  `<circle class="key-grip" cx="0" cy="-124" r="50"/><path class="key-grip" d="M-30-92h60V10h-60z"/>` +
  `</g></g>` +
  `</svg>`;

export interface Key {
  /** Starts to turn while a button is held. dir: 1 approves, -1 refuses */
  hold(dir: 1 | -1): void;
  /** The button or the key is let go. False if it was too early: the key turns back. */
  release(): boolean;
  /** Turns all the way, for the keyboard */
  turn(dir: 1 | -1): void;
  /** Upright again and ready for the next question */
  reset(): void;
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const within = (angle: number) => Math.max(-STOP, Math.min(STOP, angle));

/** Moves the key in the dial with some weight, and reports when it has reached a stop */
export function mountKey(dial: SVGSVGElement, reached: (dir: 1 | -1) => void): Key {
  const key = dial.querySelector<SVGGElement>('.key')!;
  let angle = 0;
  let speed = 0;
  let target = 0;
  let mode: 'free' | 'held' | 'dragged' | 'falling' | 'locked' = 'free';
  let dir: 1 | -1 = 1;
  let heldSince = 0;
  let frame = 0;
  let before = 0;

  const draw = () => key.setAttribute('transform', `rotate(${angle.toFixed(2)})`);

  function lockIfThere(): boolean {
    if (mode === 'locked' || Math.abs(target) !== STOP || Math.abs(angle) < STOP - 0.5) return false;
    angle = target;
    mode = 'locked';
    draw();
    reached(angle > 0 ? 1 : -1);
    return true;
  }

  function step(now: number): void {
    const passed = Math.min(0.032, (now - before) / 1000);
    before = now;
    if (mode === 'held') target = dir * STOP * Math.min(1, ((now - heldSince) / HOLD_TIME) ** 1.6);
    speed += (STIFFNESS * (target - angle) - DAMPING * speed) * passed;
    angle += speed * passed;
    if (Math.abs(angle) > STOP) {
      angle = within(angle);
      speed = 0;
    }
    draw();
    frame = 0;
    if (lockIfThere()) return;
    const resting = mode !== 'held' && Math.abs(target - angle) < 0.05 && Math.abs(speed) < 0.5;
    if (!resting) move();
  }

  function move(): void {
    if (calm()) {
      angle = target;
      speed = 0;
      draw();
      lockIfThere();
      return;
    }
    if (frame) return;
    before = performance.now();
    frame = requestAnimationFrame(step);
  }

  function aim(to: number): void {
    target = within(to);
    move();
  }

  function fall(to: 1 | -1): void {
    mode = 'falling';
    aim(to * STOP);
  }

  function fromPointer(event: PointerEvent): number {
    const box = dial.getBoundingClientRect();
    const x = event.clientX - (box.left + box.width * CENTRE.x);
    const y = event.clientY - (box.top + box.height * CENTRE.y);
    return (Math.atan2(x, -y) * 180) / Math.PI;
  }

  let pointerBefore = 0;
  key.addEventListener('pointerdown', (event) => {
    if (mode !== 'free' || event.button !== 0) return;
    event.preventDefault();
    key.setPointerCapture(event.pointerId);
    mode = 'dragged';
    pointerBefore = fromPointer(event);
    target = angle;
  });
  key.addEventListener('pointermove', (event) => {
    if (mode !== 'dragged') return;
    const pointer = fromPointer(event);
    // Across the bottom the angle jumps from 180 to -180
    const turned = ((pointer - pointerBefore + 540) % 360) - 180;
    pointerBefore = pointer;
    aim(target + turned);
  });
  for (const end of ['pointerup', 'pointercancel'] as const) key.addEventListener(end, () => release());

  function release(): boolean {
    if (mode !== 'held' && mode !== 'dragged') return true;
    const tipsOver = Math.abs(angle) > TIPS_OVER;
    if (tipsOver) fall(angle > 0 ? 1 : -1);
    else {
      mode = 'free';
      aim(0);
    }
    return tipsOver;
  }

  return {
    hold(to) {
      if (mode !== 'free') return;
      if (calm()) return fall(to);
      mode = 'held';
      dir = to;
      heldSince = performance.now();
      move();
    },
    release,
    turn(to) {
      if (mode === 'free' || mode === 'held') fall(to);
    },
    reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      angle = speed = target = 0;
      mode = 'free';
      draw();
    },
  };
}
