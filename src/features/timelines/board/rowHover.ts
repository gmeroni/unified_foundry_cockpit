/**
 * Row hover in both panes (backlog, "Smaller gaps"). A table row and its Gantt
 * row are separate elements in separate panes, so `:hover` lights only the one
 * under the pointer. One delegated `pointerover` on the board's scroller marks
 * every element carrying the hovered `data-row-id` with `data-hover`, and the
 * panes' CSS paints that like `:hover`. No React state: hovering re-renders
 * nothing, which matters on a 500-row board.
 */

const ATTR = 'data-hover';

export function linkRowHover(root: HTMLElement): () => void {
  let current: string | null = null;

  const clear = (): void => {
    for (const el of root.querySelectorAll(`[${ATTR}]`)) el.removeAttribute(ATTR);
    current = null;
  };

  const mark = (id: string): void => {
    clear();
    current = id;
    for (const el of root.querySelectorAll(`[data-row-id="${CSS.escape(id)}"]`)) {
      el.setAttribute(ATTR, '');
    }
  };

  const onOver = (e: PointerEvent): void => {
    const row = (e.target as Element | null)?.closest?.('[data-row-id]');
    const id = row && root.contains(row) ? row.getAttribute('data-row-id') : null;
    if (id === current) return;
    if (id) mark(id);
    else clear();
  };

  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointerleave', clear);
  return () => {
    root.removeEventListener('pointerover', onOver);
    root.removeEventListener('pointerleave', clear);
    clear();
  };
}
