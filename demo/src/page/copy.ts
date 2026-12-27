import { element } from './show.ts';

/** A button on every block of code that copies it */
export function addCopyButtons(blocks: Iterable<HTMLPreElement>): void {
  if (!navigator.clipboard) return;
  for (const block of blocks) {
    const button = element('button', 'small copy', 'Copy');
    button.type = 'button';
    button.addEventListener('click', async () => {
      await navigator.clipboard.writeText(block.textContent ?? '');
      button.textContent = 'Copied';
      setTimeout(() => (button.textContent = 'Copy'), 1600);
    });
    const frame = element('div', 'code');
    block.replaceWith(frame);
    frame.append(block, button);
  }
}
