import { afterEach, describe, expect, it } from 'vitest';
import { refocusAfterDowngrade } from './downgradeFocus';

afterEach(() => {
  document.body.innerHTML = '';
});

function page(): HTMLElement {
  document.body.innerHTML = `
    <h1 class="tl-boardhead__h1" tabindex="-1">Board</h1>
    <div id="root">
      <div class="tl-trow" data-row-id="a">
        <div role="gridcell" data-col="num" tabindex="-1">1</div>
        <div role="gridcell" data-col="name" tabindex="-1">A</div>
      </div>
      <div class="tl-trow" data-row-id="b">
        <div role="gridcell" data-col="name" tabindex="-1">B</div>
      </div>
      <button id="edit">Edit</button>
    </div>`;
  return document.getElementById('root') as HTMLElement;
}

describe('refocusAfterDowngrade', () => {
  it('leaves focus that survived alone', () => {
    const root = page();
    (document.getElementById('edit') as HTMLElement).focus();
    expect(refocusAfterDowngrade(root, 'a')).toBeNull();
    expect(document.activeElement?.id).toBe('edit');
  });

  it("moves focus from <body> to the focused row's ID cell", () => {
    const root = page();
    refocusAfterDowngrade(root, 'a');
    expect(document.activeElement?.getAttribute('data-col')).toBe('num');
  });

  it('falls back to the first cell when ID is hidden, then to the heading', () => {
    const root = page();
    refocusAfterDowngrade(root, 'b');
    expect(document.activeElement?.textContent).toBe('B');
    (document.activeElement as HTMLElement).blur();
    refocusAfterDowngrade(root, null);
    expect(document.activeElement?.className).toBe('tl-boardhead__h1');
  });
});
