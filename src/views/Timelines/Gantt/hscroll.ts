/**
 * The Gantt's own horizontal scrollbar, as plain numbers (RQ-0011, design.md §3.3).
 *
 * WHY THE GANTT HAS A PROXY BAR. In the Split and Gantt layouts on a fine
 * pointer the board scroller hides its native horizontal bar (`overflow-x:
 * hidden`, timelines.css). That bar ran the full width of the board, under the
 * table pane too, so the person read it as the table's second bar. The Gantt
 * gets its own bar instead (GanttHScroll.tsx): it starts at the splitter and
 * ends at the board's right edge, beside the table's proxy (TablePane.tsx).
 *
 * ONE TO ONE WITH THE SCROLLER. The proxy's visible width is the part of the
 * scroller right of the table and the 1px splitter, and its spacer is the Gantt
 * pane's width. So its scroll range is exactly the scroller's
 * (`tableWidth + 1 + paneWidth - clientWidth`), and `proxy.scrollLeft` is
 * `scroller.scrollLeft` with no conversion.
 *
 * SIDEWAYS WHEELS. `overflow-x: hidden` also stops the browser's own sideways
 * wheel and Shift+wheel, so the pane's wheel handler moves the scroller itself
 * by `wheelDx` (useGanttInteractions.ts).
 */

/** The splitter between the panes, in px. */
export const SPLITTER_W = 1;
/** Pixels per wheel "line" (deltaMode 1), as the table's proxy uses. */
export const LINE_PX = 16;

export interface ProxyGeometry {
  /** The proxy's own width: the scroller's client width right of the splitter. */
  width: number;
  /** The spacer inside it: the Gantt pane's width. */
  spacer: number;
  /** How far it scrolls, equal to the board scroller's horizontal range. */
  range: number;
}

export function ganttProxy(p: {
  clientWidth: number;
  tableWidth: number;
  paneWidth: number;
}): ProxyGeometry {
  const width = Math.max(0, p.clientWidth - p.tableWidth - SPLITTER_W);
  const spacer = Math.max(0, p.paneWidth);
  return { width, spacer, range: Math.max(0, spacer - width) };
}

/** What `wheelDx` reads off a WheelEvent. */
export interface WheelLike {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

/**
 * The sideways pixel delta of a wheel gesture, or 0 when it is not sideways.
 *
 * Sideways means the horizontal delta dominates (a trackpad swipe, a tilt
 * wheel) or Shift is held (Shift+wheel, which some engines still report as
 * deltaY). Ctrl/Meta is zoom, never a scroll. `pageW` is what one "page"
 * (deltaMode 2) is worth: the Gantt's visible width.
 */
export function wheelDx(e: WheelLike, pageW: number): number {
  if (e.ctrlKey || e.metaKey) return 0;
  const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? pageW : 1;
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return e.deltaX * unit;
  if (e.shiftKey) return (e.deltaX !== 0 ? e.deltaX : e.deltaY) * unit;
  return 0;
}
