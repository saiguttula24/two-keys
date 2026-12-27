const TOKEN = /(\/\/.*$)|('(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(import|from|export|const|await|type|if|return|typeof)\b/gm;

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Light coloring for TypeScript: comments gray, keywords bold, and red only for 'refuse' */
export function paint(code: string): string {
  let html = '';
  let position = 0;
  for (const match of code.matchAll(TOKEN)) {
    const [found, comment, text] = match;
    html += escape(code.slice(position, match.index));
    position = match.index + found.length;
    if (comment) html += `<i>${escape(found)}</i>`;
    else if (text) html += found === "'refuse'" ? `<em>${escape(found)}</em>` : escape(found);
    else html += `<b>${found}</b>`;
  }
  return html + escape(code.slice(position));
}
