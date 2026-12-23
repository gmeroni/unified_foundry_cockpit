/**
 * Dependency arrow routing for the Gantt's one SVG layer (design.md §4.5):
 * orthogonal paths with square corners, an 8px horizontal stub out of and into
 * every bar, and a 6px × 6px filled head whose tip touches the target edge.
 * Pure geometry, tested per link type.
 *
 * ANCHORS. F types leave the predecessor's right edge, S types its left edge;
 * *S types enter the successor's left edge, *F its right edge. Both at the
 * mark's vertical centre. A milestone's anchors are the diamond's vertices and a
 * container's the bracket ends; geometry.ts already reports those as left/right.
 *
 * THE PATH STOPS AT THE HEAD'S BASE, not at the target edge, so a 1px or 2px
 * stroke never pokes through the triangle's tip.
 *
 * HIDDEN ENDPOINTS are resolved by the caller (`anchorOf`): a row hidden by a
 * collapse maps to its nearest visible ancestor's bracket; a row hidden by a
 * filter maps to nothing and its arrows are not drawn. Two ends that resolve to
 * the same row draw nothing.
 *
 * STRICT LINKS DRAW AT 2px, flexible and record-only ones at 1px (design.md
 * §4.5): the weight says which links carry their successor along. `strict` is
 * the link's EFFECTIVE strictness (effectiveStrictness(dep, board mode) ===
 * 'strict'); the pane decides it, this file only draws it. Absent = not strict.
 */

import type { TlDepType } from '@/domain/timelines';

export const STUB = 8;
export const HEAD_LEN = 6;
export const HEAD_HALF = 3;

export interface Pt {
  x: number;
  y: number;
}

/** A mark's attachment points in body coordinates, plus its row box edges. */
export interface Anchor {
  left: number;
  right: number;
  /** Vertical centre of the mark. */
  y: number;
  /** The row box's top and bottom: where a back-route crosses between rows. */
  rowTop: number;
  rowBottom: number;
}

export interface Routed {
  points: Pt[];
  head: [Pt, Pt, Pt];
  /** 1: the head points right (enters a left edge); -1: it points left. */
  dir: 1 | -1;
}

function dedupe(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || last.x !== p.x || last.y !== p.y) out.push(p);
  }
  return out;
}

export function route(type: TlDepType, src: Anchor, tgt: Anchor): Routed {
  const x1 = type[0] === 'F' ? src.right : src.left;
  const y1 = src.y;
  const toLeft = type[1] === 'S';
  const x2 = toLeft ? tgt.left : tgt.right;
  const y2 = tgt.y;
  // The boundary between the two rows, on the source row's side.
  const yb = y2 >= y1 ? src.rowBottom : src.rowTop;

  let pts: Pt[];
  switch (type) {
    case 'FS':
      pts =
        x2 - STUB >= x1 + STUB
          ? [
              { x: x1, y: y1 },
              { x: x1 + STUB, y: y1 },
              { x: x1 + STUB, y: y2 },
              { x: x2, y: y2 },
            ]
          : [
              { x: x1, y: y1 },
              { x: x1 + STUB, y: y1 },
              { x: x1 + STUB, y: yb },
              { x: x2 - STUB, y: yb },
              { x: x2 - STUB, y: y2 },
              { x: x2, y: y2 },
            ];
      break;
    case 'SS': {
      const xm = Math.min(x1, x2) - STUB;
      pts = [
        { x: x1, y: y1 },
        { x: xm, y: y1 },
        { x: xm, y: y2 },
        { x: x2, y: y2 },
      ];
      break;
    }
    case 'FF': {
      const xm = Math.max(x1, x2) + STUB;
      pts = [
        { x: x1, y: y1 },
        { x: xm, y: y1 },
        { x: xm, y: y2 },
        { x: x2, y: y2 },
      ];
      break;
    }
    case 'SF':
      pts = [
        { x: x1, y: y1 },
        { x: x1 - STUB, y: y1 },
        { x: x1 - STUB, y: yb },
        { x: x2 + STUB, y: yb },
        { x: x2 + STUB, y: y2 },
        { x: x2, y: y2 },
      ];
      break;
  }
  const dir: 1 | -1 = toLeft ? 1 : -1;
  const baseX = x2 - dir * HEAD_LEN;
  const body = dedupe([...pts.slice(0, -1), { x: baseX, y: y2 }]);
  return {
    points: body,
    head: [
      { x: x2, y: y2 },
      { x: baseX, y: y2 - HEAD_HALF },
      { x: baseX, y: y2 + HEAD_HALF },
    ],
    dir,
  };
}

const r = (n: number): number => Math.round(n * 10) / 10;

/** An SVG path of H and V segments (L only if a caller passes a diagonal). */
export function toPath(points: readonly Pt[]): string {
  if (points.length === 0) return '';
  let d = `M${r(points[0].x)} ${r(points[0].y)}`;
  for (let i = 1; i < points.length; i += 1) {
    const p = points[i];
    const q = points[i - 1];
    if (p.y === q.y) d += `H${r(p.x)}`;
    else if (p.x === q.x) d += `V${r(p.y)}`;
    else d += `L${r(p.x)} ${r(p.y)}`;
  }
  return d;
}

export function toPolygon(points: readonly Pt[]): string {
  return points.map((p) => `${r(p.x)},${r(p.y)}`).join(' ');
}

export interface ArrowLink {
  id: string;
  predId: string;
  succId: string;
  type: TlDepType;
  violated: boolean;
  /** Effective strictness is 'strict'. Absent or false: drawn at 1px. */
  strict?: boolean;
}

export interface ArrowGeom extends ArrowLink {
  d: string;
  head: string;
  /** The rows the arrow is drawn between after collapse resolution. */
  from: string;
  to: string;
}

/**
 * Routes every link whose two ends resolve to two different visible marks.
 * `anchorOf` returns the visible row an endpoint is drawn at, with its anchor.
 */
export function layoutArrows(
  links: Iterable<ArrowLink>,
  anchorOf: (rowId: string) => { rowId: string; anchor: Anchor } | null,
): ArrowGeom[] {
  const out: ArrowGeom[] = [];
  for (const link of links) {
    const a = anchorOf(link.predId);
    const b = anchorOf(link.succId);
    if (!a || !b || a.rowId === b.rowId) continue;
    const routed = route(link.type, a.anchor, b.anchor);
    out.push({
      ...link,
      d: toPath(routed.points),
      head: toPolygon(routed.head),
      from: a.rowId,
      to: b.rowId,
    });
  }
  return out;
}
