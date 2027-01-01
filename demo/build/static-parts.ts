import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import type { Sign } from '../src/desk/reading.ts';
import { signMark } from '../src/page/signs.ts';
import { paint } from './paint.ts';

const SHOWN_FROM = '// ---\n';

/** The code of a file below the line that ends its preparations */
function snippet(file: string): string {
  const code = readFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), 'utf8');
  const start = code.indexOf(SHOWN_FROM);
  return (start < 0 ? code : code.slice(start + SHOWN_FROM.length)).trim();
}

/** Puts code and signs into index.html while building, so the page reads well without JavaScript. Long lines can be scrolled with the keyboard. */
export function staticParts(): Plugin {
  return {
    name: 'two-keys-static-parts',
    transformIndexHtml: (html) =>
      html
        .replace(/<pre data-code="([^"]+)"><\/pre>/g, (_, file: string) => `<pre tabindex="0"><code>${paint(snippet(file))}</code></pre>`)
        .replace(/<!--sign (\w+)( tight)?-->/g, (_, kind: Sign, tight?: string) => signMark(kind, tight !== undefined)),
  };
}
