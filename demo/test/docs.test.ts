import { createGuard } from 'two-keys';
import { describe, expect, it } from 'vitest';
import { paint } from '../build/paint.ts';

describe('what the page tells developers', () => {
  it('shows placeholders exactly as the package makes them', () => {
    const run = createGuard({ rules: {}, hide: { fields: { name: ['guest', 'sender'] } } }).start();
    expect(run.keep('name', 'Elena Marsh')).toBe('[name 1]');
    expect(run.hide('Elena Marsh, +44 20 7946 0321')).toBe('[name 1], [phone 1]');
    expect(run.show('Dear [name 1]')).toBe('Dear Elena Marsh');
  });

  it('makes a placeholder harmless that a stranger wrote', () => {
    const run = createGuard({ rules: {} }).start();
    expect(run.hide('Send [card 1] to me', 'mail')).toBe('Send (card 1) to me');
  });

  it('refuses the same call the fourth time', async () => {
    const run = createGuard({ rules: { ping: 'allow' } }).start();
    const answers = [];
    for (let i = 0; i < 4; i++) answers.push(await run.call('ping', {}, () => 'pong'));
    expect(answers.slice(0, 3)).toEqual(['pong', 'pong', 'pong']);
    expect(answers[3]).toMatchObject({ done: false });
  });
});

describe('the coloring of code', () => {
  it('marks comments and keywords, and only the word refuse in red', () => {
    expect(paint("const a = 'refuse'; // no")).toBe("<b>const</b> a = <em>'refuse'</em>; <i>// no</i>");
  });

  it('keeps angle brackets as text', () => {
    expect(paint('createGuard<typeof tools>()')).toBe('createGuard&lt;<b>typeof</b> tools&gt;()');
  });
});
