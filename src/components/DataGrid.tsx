import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { EmptyState } from './ui';
import { assertBandGroups } from './bandGroups';

export interface DataGridGroup {
  /** Text rendered in the spanning group header cell. */
  label: string;
  /** Number of leaf columns this group spans, in column order. */
  span: number;
  /** Optional extra class on the group header cell (e.g. to band a quarter). */
  className?: string;
}

export interface DataGridColumn<T> {
  key: string;
  header: ReactNode;
  align?: 'left' | 'right' | 'center';
  /** CSS width, e.g. '160px'. Also used to compute sticky-column offsets. */
  width?: string;
  /** Freeze this column horizontally (typically the leading label column). */
  sticky?: boolean;
  className?: string;
  /** Optional per-cell inline style (e.g. value-based tint). Merged over the
   * grid's own width/sticky style, so it wins for properties like background. */
  cellStyle?: (row: T, rowIndex: number) => CSSProperties | undefined;
  render: (row: T, rowIndex: number) => ReactNode;
}

export interface DataGridFooterCell {
  key: string;
  content: ReactNode;
  /** Leaf columns this footer cell spans (e.g. 4 to sit under a month band). */
  colSpan?: number;
  align?: 'left' | 'right' | 'center';
  /** Freeze at the left edge (typically the leading label cell). */
  sticky?: boolean;
  className?: string;
}

export interface DataGridProps<T> {
  columns: DataGridColumn<T>[];
  /** Optional second header row of month/quarter bands spanning columns. */
  groups?: DataGridGroup[];
  /** Optional summary row rendered in a <tfoot> (e.g. per-month totals). */
  footer?: DataGridFooterCell[];
  /** Optional multiple <tfoot> rows (e.g. FTE totals + a € run-rate row).
   * Takes precedence over `footer` when provided. */
  footerRows?: DataGridFooterCell[][];
  rows: T[];
  rowKey: (row: T, i: number) => string;
  caption?: string;
  /** Accessible name when no visible caption is wanted. */
  ariaLabel?: string;
  /** Title shown in the empty-state when there are no rows. */
  emptyTitle?: string;
  /** Supporting hint shown under the empty-state title. */
  emptyHint?: string;
  dense?: boolean;
  /** Extra class on the grid ROOT. Consumers tune the grid by setting its
   * --dg-* custom properties on this class, instead of reaching into .dg__*
   * internals from their own stylesheet. */
  className?: string;
  /** Fit all columns within the container (no horizontal scroll): fixed table
   * layout at width:100%. Columns with an explicit `width` keep it; the rest
   * share the remaining space equally. */
  fit?: boolean;
  /** Optional band label (e.g. an "Area") rendered as a full-width spanning
   * row whenever it changes from the previous row. */
  rowGroupLabel?: (row: T, i: number) => string | null;
  /** Optional per-body-row extras (a class and drag-and-drop targets), for a
   * consumer that lets rows be reordered. Opt-in; omitted rows are unchanged. */
  rowProps?: (row: T, i: number) => DataGridRowProps | undefined;
}

export interface DataGridRowProps {
  className?: string;
  onDragOver?: (e: DragEvent<HTMLTableRowElement>) => void;
  onDrop?: (e: DragEvent<HTMLTableRowElement>) => void;
}

type Coord = { r: number; c: number };

const FOCUSABLE_SELECTOR =
  'input:not([disabled]), button:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [href]';

function findFocusable(cell: HTMLElement | null | undefined): HTMLElement | null {
  if (!cell) return null;
  return cell.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
}

const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** An <input> or <textarea> whose arrow keys move a caret. */
function isTextEditable(el: HTMLElement): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type);
}

/** Style with support for the component-local CSS custom property below. */
type StickyStyle = CSSProperties & { '--dg-left'?: string; '--dg-sticky-w'?: string };

/**
 * Merge a memoized per-column base style with an optional per-row/per-cell
 * override, without allocating when there's nothing to merge — the common
 * case for columns that don't tint by value. `extra` always wins (matches the
 * original `{ ...base, ...extra }` spread order).
 */
function mergeCellStyle(
  base: StickyStyle | undefined,
  extra: CSSProperties | undefined,
): CSSProperties | undefined {
  if (!extra) return base;
  if (!base) return extra;
  return { ...base, ...extra };
}

export function DataGrid<T>({
  columns,
  groups,
  footer,
  footerRows,
  rows,
  rowKey,
  caption,
  ariaLabel,
  emptyTitle = 'Nothing here yet',
  emptyHint,
  dense = false,
  fit = false,
  className,
  rowGroupLabel,
  rowProps,
}: DataGridProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cellRefs = useRef<Map<string, HTMLTableCellElement>>(new Map());
  const activeRef = useRef<Coord>({ r: 0, c: 0 });

  const colCount = columns.length;
  const rowCount = rows.length;

  // The bands must cover every column exactly once. Callers used to assert this
  // in a comment; a miscount shifts every header after it, which reads as a
  // rendering glitch rather than an off-by-one in the caller. Dev-only.
  if (groups && groups.length > 0) assertBandGroups(groups, colCount);

  // A single stable ref callback shared by every cell (identity never changes
  // across renders), so React never has to detach+reattach ~rowCount*colCount
  // refs on a commit that didn't actually add/remove cells. React 19 lets a
  // ref callback return a cleanup closure that runs on detach — that closure
  // captures the coordinates read from the cell's own data attributes at
  // attach time, so no per-(r,c) closure allocation is needed either.
  const setCellRef = useCallback((el: HTMLTableCellElement | null) => {
    if (!el) return;
    const key = `${el.dataset.dgR}-${el.dataset.dgC}`;
    cellRefs.current.set(key, el);
    return () => {
      cellRefs.current.delete(key);
    };
  }, []);

  const applyRoving = useCallback((r: number, c: number) => {
    const activeKey = `${r}-${c}`;
    cellRefs.current.forEach((cellEl, key) => {
      const focusable = findFocusable(cellEl);
      if (!focusable) return;
      focusable.tabIndex = key === activeKey ? 0 : -1;
    });
  }, []);

  const findFirstFocusable = useCallback((): Coord | null => {
    for (let r = 0; r < rowCount; r++) {
      for (let c = 0; c < colCount; c++) {
        if (findFocusable(cellRefs.current.get(`${r}-${c}`))) return { r, c };
      }
    }
    return null;
  }, [rowCount, colCount]);

  // `colCount` and `rowCount` catch a grid that grew or shrank; they miss a
  // same-SHAPED swap, which is exactly what switching quarters is: 13 columns
  // before and after (1 sticky Resource column + 3 months x 4 weeks), but the
  // 12 week columns are keyed by week, so every key just changed. Each `<td>`
  // below is keyed by `col.key`, so React remounts a fresh <input> underneath
  // it, at the default tabIndex=0, and this effect never notices because
  // neither count moved. Fingerprint the keys actually rendered instead — the
  // key list rather than depending on
  // `columns` itself: at least one caller (WeeklyCapacityGrid) rebuilds that
  // array on every FTE commit anywhere in the grid, because its `columns` memo
  // depends on `allocIdx`, and the array's identity would then re-run this
  // effect on every keystroke instead of only when the shape or the column
  // identities actually change.
  const columnsKey = columns.map((col) => col.key).join('|');

  // (Re)apply roving tabindex whenever the grid's shape changes, clamping the
  // remembered active coordinate and falling back to the first focusable cell.
  useLayoutEffect(() => {
    let { r, c } = activeRef.current;
    r = Math.min(r, Math.max(0, rowCount - 1));
    c = Math.min(c, Math.max(0, colCount - 1));
    if (!findFocusable(cellRefs.current.get(`${r}-${c}`))) {
      const first = findFirstFocusable();
      if (first) {
        r = first.r;
        c = first.c;
      }
    }
    activeRef.current = { r, c };
    applyRoving(r, c);
  }, [rowCount, colCount, rows, columnsKey, applyRoving, findFirstFocusable]);

  // Both return whether focus actually moved, so the key handler only calls
  // preventDefault when it did.
  const moveFocus = useCallback(
    (r: number, c: number, dr: number, dc: number): boolean => {
      let nr = r;
      let nc = c;
      for (;;) {
        nr += dr;
        nc += dc;
        if (nr < 0 || nr >= rowCount || nc < 0 || nc >= colCount) return false;
        const focusable = findFocusable(cellRefs.current.get(`${nr}-${nc}`));
        if (focusable) {
          activeRef.current = { r: nr, c: nc };
          applyRoving(nr, nc);
          focusable.focus();
          return true;
        }
      }
    },
    [rowCount, colCount, applyRoving],
  );

  const jumpRowEdge = useCallback(
    (r: number, toEnd: boolean): boolean => {
      const range = toEnd
        ? Array.from({ length: colCount }, (_, i) => colCount - 1 - i)
        : Array.from({ length: colCount }, (_, i) => i);
      for (const c of range) {
        const focusable = findFocusable(cellRefs.current.get(`${r}-${c}`));
        if (focusable) {
          activeRef.current = { r, c };
          applyRoving(r, c);
          focusable.focus();
          return true;
        }
      }
      return false;
    },
    [colCount, applyRoving],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      // Modified arrows belong to the control (select text, word jumps, OS
      // shortcuts); an earlier handler that took the key keeps it.
      if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement;
      const cellEl = target.closest<HTMLElement>('[data-dg-r]');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.dgR);
      const c = Number(cellEl.dataset.dgC);

      // A select keeps its own keys; a text field keeps the caret unless it is
      // already at the edge the key is heading for.
      const isSelect = target instanceof HTMLSelectElement;
      const isText = isTextEditable(target);
      let edgeOk = true;
      let vertical = true;
      if (isSelect) {
        edgeOk = false;
        vertical = false;
      } else if (isText) {
        const el = target as HTMLInputElement | HTMLTextAreaElement;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const collapsed = start !== null && start === end;
        // A cell just tabbed or arrowed into has its whole value selected: that
        // is "navigating", not "editing", so the arrow moves on at once, as it
        // always did. Only a caret the user placed keeps the arrow keys.
        const allSelected = start === 0 && end === el.value.length && el.value.length > 0;
        const atStart = allSelected || (collapsed && start === 0);
        const atEnd = allSelected || (collapsed && start === el.value.length);
        // selectionStart is null for input types without a caret (number): keep
        // the arrows for the field.
        if (start === null) edgeOk = false;
        else if (e.key === 'ArrowLeft' || e.key === 'Home') edgeOk = atStart;
        else if (e.key === 'ArrowRight' || e.key === 'End') edgeOk = atEnd;
        if (el instanceof HTMLTextAreaElement) vertical = false;
      }

      let moved = false;
      switch (e.key) {
        case 'ArrowRight':
          if (edgeOk) moved = moveFocus(r, c, 0, 1);
          break;
        case 'ArrowLeft':
          if (edgeOk) moved = moveFocus(r, c, 0, -1);
          break;
        case 'ArrowDown':
          if (vertical) moved = moveFocus(r, c, 1, 0);
          break;
        case 'ArrowUp':
          if (vertical) moved = moveFocus(r, c, -1, 0);
          break;
        case 'Home':
          if (edgeOk) moved = jumpRowEdge(r, false);
          break;
        case 'End':
          if (edgeOk) moved = jumpRowEdge(r, true);
          break;
        default:
          break;
      }
      if (moved) e.preventDefault();
    },
    [moveFocus, jumpRowEdge],
  );

  const handleFocusCapture = useCallback(
    (e: FocusEvent<HTMLDivElement>) => {
      const cellEl = (e.target as HTMLElement).closest<HTMLElement>('[data-dg-r]');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.dgR);
      const c = Number(cellEl.dataset.dgC);
      if (activeRef.current.r === r && activeRef.current.c === c) return;
      activeRef.current = { r, c };
      applyRoving(r, c);
    },
    [applyRoving],
  );

  // Sticky columns are assumed to be leading columns; compute a cumulative
  // left offset in px for each so multiple frozen columns can stack.
  const { stickyLeft, stickyWidth } = useMemo(() => {
    const offsets: (number | undefined)[] = [];
    let running = 0;
    for (const col of columns) {
      if (col.sticky) {
        offsets.push(running);
        const w = col.width ? parseFloat(col.width) : NaN;
        running += Number.isFinite(w) ? w : 0;
      } else {
        offsets.push(undefined);
      }
    }
    return { stickyLeft: offsets, stickyWidth: running };
  }, [columns]);

  // The right edge of the last frozen column gets a shadow so the freeze
  // boundary reads on horizontal scroll.
  const lastStickyIndex = useMemo(() => {
    let idx = -1;
    columns.forEach((col, i) => {
      if (col.sticky) idx = i;
    });
    return idx;
  }, [columns]);

  // The width/sticky-offset half of a cell's style depends only on its column
  // (via `stickyLeft`), never on the row — precompute one style object per
  // column instead of building a fresh one for every cell on every render.
  // Safe to share the same object across cells/renders because nothing here
  // ever mutates it (see `mergeCellStyle`, which always allocates a NEW object
  // when there's a per-row style to merge in, rather than writing into this).
  const baseCellStyles = useMemo<(StickyStyle | undefined)[]>(
    () =>
      columns.map((col, i) => {
        const left = stickyLeft[i];
        if (left === undefined && !col.width) return undefined;
        const style: StickyStyle = {};
        if (col.width) style.width = col.width;
        if (left !== undefined) style['--dg-left'] = `${left}px`;
        return style;
      }),
    [columns, stickyLeft],
  );

  let lastBandLabel: string | null = null;

  // aria-rowcount is the TOTAL rows of the grid, header and footer rows
  // included, not just the data rows (band rows are structural and not counted).
  const headRowCount = (groups && groups.length > 0 ? 1 : 0) + 1;
  const footRowCount = (footerRows ?? (footer ? [footer] : [])).length;

  // The container is not itself interactive: it never takes focus and has no
  // click behaviour. onKeyDown/onFocusCapture DELEGATE arrow-key roving between
  // the cells' own focusable controls, which is why there is no role or
  // tabIndex — either would put a phantom stop in the tab order.
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- keyboard delegation, see above
    <div
      ref={containerRef}
      className={
        'dg' +
        (dense ? ' dg--dense' : '') +
        (fit ? ' dg--fit' : '') +
        (className ? ' ' + className : '')
      }
      onKeyDown={handleKeyDown}
      onFocusCapture={handleFocusCapture}
    >
      <div
        className="dg__scroll"
        style={stickyWidth ? ({ '--dg-sticky-w': `${stickyWidth}px` } as StickyStyle) : undefined}
      >
        <table
          role="grid"
          aria-label={caption ? undefined : ariaLabel}
          className="dg__table"
          aria-rowcount={headRowCount + rowCount + footRowCount}
        >
          {caption && <caption className="dg__caption">{caption}</caption>}
          <colgroup>
            {columns.map((col) => (
              <col key={col.key} style={col.width ? { width: col.width } : undefined} />
            ))}
          </colgroup>
          <thead>
            {groups && groups.length > 0 && (
              <tr className="dg__row--group">
                {groups.map((g, i) => (
                  <th
                    key={`g-${i}-${g.label}`}
                    scope="colgroup"
                    colSpan={g.span}
                    className={'dg__group' + (g.className ? ` ${g.className}` : '')}
                  >
                    {g.label}
                  </th>
                ))}
              </tr>
            )}
            <tr className="dg__row--head">
              {columns.map((col, c) => (
                <th
                  key={col.key}
                  scope="col"
                  className={
                    'dg__colhead' +
                    (col.sticky ? ' dg__cell--sticky dg__colhead--sticky' : '') +
                    (col.sticky && c === lastStickyIndex ? ' dg__cell--sticky-edge' : '') +
                    (col.align ? ` dg__cell--${col.align}` : '') +
                    (col.className ? ` ${col.className}` : '')
                  }
                  style={baseCellStyles[c]}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowCount === 0 ? (
              <tr>
                <td colSpan={colCount} className="dg__empty">
                  <EmptyState title={emptyTitle} hint={emptyHint} />
                </td>
              </tr>
            ) : (
              rows.map((row, r) => {
                const label = rowGroupLabel ? rowGroupLabel(row, r) : null;
                const showBand = label != null && label !== lastBandLabel;
                lastBandLabel = label;
                const key = rowKey(row, r);
                const extra = rowProps?.(row, r);
                return (
                  <Fragment key={key}>
                    {showBand && (
                      <tr className="dg__row--band">
                        <th scope="rowgroup" colSpan={colCount} className="dg__band">
                          {label}
                        </th>
                      </tr>
                    )}
                    <tr
                      className={'dg__row' + (extra?.className ? ` ${extra.className}` : '')}
                      onDragOver={extra?.onDragOver}
                      onDrop={extra?.onDrop}
                    >
                      {columns.map((col, c) => (
                        <td
                          key={col.key}
                          ref={setCellRef}
                          data-dg-r={r}
                          data-dg-c={c}
                          className={
                            'dg__cell' +
                            (col.sticky ? ' dg__cell--sticky' : '') +
                            (col.sticky && c === lastStickyIndex ? ' dg__cell--sticky-edge' : '') +
                            (col.align ? ` dg__cell--${col.align}` : ' dg__cell--left') +
                            (col.className ? ` ${col.className}` : '')
                          }
                          style={mergeCellStyle(baseCellStyles[c], col.cellStyle?.(row, r))}
                        >
                          {col.render(row, r)}
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                );
              })
            )}
          </tbody>
          {(() => {
            const rowsOut = footerRows ?? (footer ? [footer] : []);
            if (rowsOut.length === 0) return null;
            return (
              <tfoot>
                {rowsOut.map((fr, ri) => (
                  <tr key={`foot-${ri}`} className="dg__row--foot">
                    {fr.map((f) => (
                      <td
                        key={f.key}
                        colSpan={f.colSpan}
                        className={
                          'dg__foot' +
                          (f.sticky ? ' dg__cell--sticky' : '') +
                          (f.align ? ` dg__cell--${f.align}` : ' dg__cell--left') +
                          (f.className ? ` ${f.className}` : '')
                        }
                        style={f.sticky ? ({ '--dg-left': '0px' } as StickyStyle) : undefined}
                      >
                        {f.content}
                      </td>
                    ))}
                  </tr>
                ))}
              </tfoot>
            );
          })()}
        </table>
      </div>
    </div>
  );
}

export default DataGrid;
