// mappingGeometry -- where the Mapping view's lines start and end, measured from
// the DOM, and the curve between two points.
//
// THE LINES ARE MEASURED, NOT COMPUTED. A name node grows when it expands to its
// quotations, a tag name wraps, the columns resize with the window, a web font
// lands late: no formula over the model knows where a row ended up. So the view
// asks the browser (`getBoundingClientRect`) for every node and tag row it
// renders, relative to the map's own box, and draws one SVG curve per tag from
// the node's right edge to the tag row's left edge. The caller re-measures in a
// layout effect and on a ResizeObserver; this file only reads.
//
// A NAME NODE'S PORT IS ON ITS HEADER ROW (at most 36px down), not the middle of
// the box: an expanded node lists its quotations below, and a line that dropped
// to the middle of the list would point at nothing.
//
// jsdom has no layout: every rect is zero, and `measureMap` answers null for an
// empty box, so a test never draws a line at 0,0.

export interface Pt {
  x: number;
  y: number;
}

export interface MapGeometry {
  /** The map's box. */
  w: number;
  h: number;
  /** Node ports by `data-node` id: the right edge, on the header row. */
  nodes: Record<string, Pt>;
  /** Tag ports by `data-tagrow` key: the left edge, mid-height. */
  tags: Record<string, Pt>;
}

const HEADER_MAX = 36;

export function measureMap(root: HTMLElement): MapGeometry | null {
  const box = root.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return null;
  const nodes: Record<string, Pt> = {};
  for (const el of root.querySelectorAll<HTMLElement>('[data-node]')) {
    const r = el.getBoundingClientRect();
    const head = el.querySelector<HTMLElement>('[data-node-head]')?.getBoundingClientRect() ?? r;
    nodes[el.dataset.node as string] = {
      x: r.right - box.left,
      y: head.top + Math.min(head.height, HEADER_MAX) / 2 - box.top,
    };
  }
  const tags: Record<string, Pt> = {};
  for (const el of root.querySelectorAll<HTMLElement>('[data-tagrow]')) {
    const r = el.getBoundingClientRect();
    tags[el.dataset.tagrow as string] = { x: r.left - box.left, y: r.top + r.height / 2 - box.top };
  }
  return { w: box.width, h: box.height, nodes, tags };
}

/** A cubic that leaves and arrives horizontally: the fan in the gutter. */
export function curve(a: Pt, b: Pt): string {
  const dx = (b.x - a.x) * 0.5;
  return `M${a.x},${a.y}C${a.x + dx},${a.y} ${b.x - dx},${b.y} ${b.x},${b.y}`;
}

/** The point a viewport coordinate is, inside the map's box. */
export function toMap(root: HTMLElement, clientX: number, clientY: number): Pt {
  const box = root.getBoundingClientRect();
  return { x: clientX - box.left, y: clientY - box.top };
}
