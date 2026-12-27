/** A text to find and the class of the <mark> around it */
export type Mark = [text: string, name: 'bar' | 'real'];

export const escape = (text: string): string =>
  text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign] ?? sign);

const forSearch = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

export function marked(text: string, marks: readonly Mark[]): string {
  const known = marks.filter(([needle]) => needle !== '').toSorted(([a], [b]) => b.length - a.length);
  if (known.length === 0) return escape(text);
  const names = new Map(known);
  const search = new RegExp(`(${known.map(([needle]) => forSearch(needle)).join('|')})`, 'g');
  return text
    .split(search)
    .map((part, index) => (index % 2 ? `<mark class="${names.get(part)}">${escape(part)}</mark>` : escape(part)))
    .join('');
}

export interface FieldOptions {
  marks?: readonly Mark[];
  /** The beginning of a part that a person does not get to see in the original, such as white text in a mail */
  hiddenFrom?: string;
}

const LONG = 28;

function value(text: string, { marks = [], hiddenFrom }: FieldOptions): string {
  const cut = hiddenFrom ? text.indexOf(hiddenFrom) : -1;
  if (cut < 0) return marked(text, marks);
  return `${marked(text.slice(0, cut), marks)}<span class="unread"><span class="unread-note">White on white in the mail. A person does not see this part.</span>${marked(text.slice(cut), marks)}</span>`;
}

/** Plain data as a list of names and values */
export function fields(data: unknown, options: FieldOptions = {}): string {
  if (typeof data !== 'object' || data === null) return `<p class="fields">${value(JSON.stringify(data) ?? '', options)}</p>`;
  const rows = Object.entries(data).map(([name, item]) => {
    const text = typeof item === 'string' ? item : JSON.stringify(item);
    return `<div class="field${text.length > LONG || text.includes('\n') ? ' long' : ''}"><dt>${escape(name)}</dt><dd>${value(text, options)}</dd></div>`;
  });
  return rows.length ? `<dl class="fields">${rows.join('')}</dl>` : '<p class="fields none">no arguments</p>';
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', html = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html) node.innerHTML = html;
  return node;
}

/** Changes the HTML only if it differs, so that running animations and the focus stay */
export function fill(node: Element, html: string): void {
  if (filled.get(node) === html) return;
  filled.set(node, html);
  node.innerHTML = html;
}
const filled = new WeakMap<Element, string>();

/** "The rule asks" becomes "The rule asks." */
export const sentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`);
