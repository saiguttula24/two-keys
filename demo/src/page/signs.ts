import type { Sign } from '../desk/reading.ts';

const DISC = 'a12 12 0 1 0 0 24a12 12 0 0 0 0-24z';
/** A keyhole as on an old door, upright, in a box of 26 */
const hole = (x: number) => `M${x - 2} 12.6a4.3 4.3 0 1 1 4 0L${x + 4.2} 21h-8.4z`;

/**
 * The keyhole signs. One lock for a call that a rule decides, a second one when a person holds the other key,
 * a plate screwed over it when the call never runs. CSS turns the keyholes, see `.sign` there.
 */
export function signMark(kind: Sign, tight = false): string {
  return (
    `<svg class="sign" data-sign="${kind}" viewBox="0 0 ${tight ? 26 : 54} 26" aria-hidden="true" focusable="false">` +
    `<path class="s-one" fill-rule="evenodd" d="M13 1${DISC}${hole(13)}"/>` +
    `<g class="s-empty"><circle cx="41" cy="13" r="10.4"/><path d="${hole(41)}"/></g>` +
    `<path class="s-two" fill-rule="evenodd" d="M41 1${DISC}${hole(41)}"/>` +
    `<g class="s-plate"><path d="M1 1h24v24H1z"/><circle cx="5.4" cy="5.4" r="1.6"/><circle cx="20.6" cy="5.4" r="1.6"/><circle cx="5.4" cy="20.6" r="1.6"/><circle cx="20.6" cy="20.6" r="1.6"/></g>` +
    `</svg>`
  );
}
