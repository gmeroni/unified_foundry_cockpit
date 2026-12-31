import { describe, expect, it } from 'vitest';
import { linkRowHover } from './rowHover';

function board(): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = `
    <div class="table"><div data-row-id="a"><span id="ta">A</span></div><div data-row-id="b"></div></div>
    <div class="gantt"><div data-row-id="a"><i id="bar"></i></div><div data-row-id="b"></div></div>
    <div id="blank"></div>`;
  document.body.append(root);
  return root;
}

const hovered = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('[data-hover]')].map((el) => el.getAttribute('data-row-id') ?? '');

describe('linkRowHover', () => {
  it('marks the row in both panes, moves with the pointer and clears on leave', () => {
    const root = board();
    const stop = linkRowHover(root);
    root.querySelector('#ta')?.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(hovered(root)).toEqual(['a', 'a']);
    root
      .querySelector('[data-row-id="b"]')
      ?.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(hovered(root)).toEqual(['b', 'b']);
    root.querySelector('#blank')?.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(hovered(root)).toEqual([]);
    root.querySelector('#bar')?.dispatchEvent(new Event('pointerover', { bubbles: true }));
    expect(hovered(root)).toEqual(['a', 'a']);
    root.dispatchEvent(new Event('pointerleave'));
    expect(hovered(root)).toEqual([]);
    stop();
    root.remove();
  });
});
