import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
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

/** Style with support for the component-local CSS custom property below. */
type StickyStyle = CSSProperties & { '--dg-left'?: string; '--dg-top'?: string };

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
  emptyTitle = 'Nothing here yet',
  emptyHint,
  dense = false,
  fit = false,
  className,
  rowGroupLabel,
  rowProps,
}: DataGridProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const groupRowRef = useRef<HTMLTableRowElement>(null);
  const cellRefs = useRef<Map<string, HTMLTableCellElement>>(new Map());
  const activeRef = useRef<Coord>({ r: 0, c: 0 });
  const [groupRowHeight, setGroupRowHeight] = useState(0);

  const colCount = columns.length;
  const rowCount = rows.length;

  // `groups` is typically a fresh array identity every render (callers build it
  // inline), which would otherwise re-run this effect — and its forced
  // `getBoundingClientRect()` layout read — on every commit. Fingerprint the
  // content actually rendered in the group row instead: a plain string
  // compares by value, so the effect only re-fires when the band labels/spans
  // could plausibly have changed the row's height, not on every render.
  const groupsKey =
    groups && groups.length > 0
      ? groups.map((g) => `${g.label}|${g.span}|${g.className ?? ''}`).join('||')
      : '';

  // The bands must cover every column exactly once. Callers used to assert this
  // in a comment; a miscount shifts every header after it, which reads as a
  // rendering glitch rather than an off-by-one in the caller. Dev-only.
  if (groups && groups.length > 0) assertBandGroups(groups, colCount);

  useLayoutEffect(() => {
    if (groupsKey && groupRowRef.current) {
      const next = groupRowRef.current.getBoundingClientRect().height;
      setGroupRowHeight((prev) => (prev === next ? prev : next));
    } else {
      setGroupRowHeight((prev) => (prev === 0 ? prev : 0));
    }
  }, [groupsKey, dense, colCount]);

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
  // same way `groupsKey` above fingerprints `groups` — rather than depending on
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

  const moveFocus = useCallback(
    (r: number, c: number, dr: number, dc: number) => {
      let nr = r;
      let nc = c;
      for (;;) {
        nr += dr;
        nc += dc;
        if (nr < 0 || nr >= rowCount || nc < 0 || nc >= colCount) return;
        const focusable = findFocusable(cellRefs.current.get(`${nr}-${nc}`));
        if (focusable) {
          activeRef.current = { r: nr, c: nc };
          applyRoving(nr, nc);
          focusable.focus();
          return;
        }
      }
    },
    [rowCount, colCount, applyRoving],
  );

  const jumpRowEdge = useCallback(
    (r: number, toEnd: boolean) => {
      const range = toEnd
        ? Array.from({ length: colCount }, (_, i) => colCount - 1 - i)
        : Array.from({ length: colCount }, (_, i) => i);
      for (const c of range) {
        const focusable = findFocusable(cellRefs.current.get(`${r}-${c}`));
        if (focusable) {
          activeRef.current = { r, c };
          applyRoving(r, c);
          focusable.focus();
          return;
        }
      }
    },
    [colCount, applyRoving],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const cellEl = (e.target as HTMLElement).closest<HTMLElement>('[data-dg-r]');
      if (!cellEl) return;
      const r = Number(cellEl.dataset.dgR);
      const c = Number(cellEl.dataset.dgC);
      switch (e.key) {
        case 'ArrowRight':
          e.preventDefault();
          moveFocus(r, c, 0, 1);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          moveFocus(r, c, 0, -1);
          break;
        case 'ArrowDown':
          e.preventDefault();
          moveFocus(r, c, 1, 0);
          break;
        case 'ArrowUp':
          e.preventDefault();
          moveFocus(r, c, -1, 0);
          break;
        case 'Home':
          e.preventDefault();
          jumpRowEdge(r, false);
          break;
        case 'End':
          e.preventDefault();
          jumpRowEdge(r, true);
          break;
        default:
          break;
      }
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
  const stickyLeft = useMemo(() => {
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
    return offsets;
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
      <div className="dg__scroll">
        <table role="grid" className="dg__table" aria-rowcount={rowCount}>
          {caption && <caption className="dg__caption">{caption}</caption>}
          <colgroup>
            {columns.map((col) => (
              <col key={col.key} style={col.width ? { width: col.width } : undefined} />
            ))}
          </colgroup>
          <thead>
            {groups && groups.length > 0 && (
              <tr role="row" className="dg__row--group" ref={groupRowRef}>
                {groups.map((g, i) => (
                  <th
                    key={`g-${i}-${g.label}`}
                    role="columnheader"
                    scope="colgroup"
                    colSpan={g.span}
                    className={'dg__group' + (g.className ? ` ${g.className}` : '')}
                  >
                    {g.label}
                  </th>
                ))}
              </tr>
            )}
            <tr role="row" className="dg__row--head">
              {columns.map((col, c) => (
                <th
                  key={col.key}
                  role="columnheader"
                  scope="col"
                  className={
                    'dg__colhead' +
                    (col.sticky ? ' dg__cell--sticky dg__colhead--sticky' : '') +
                    (col.sticky && c === lastStickyIndex ? ' dg__cell--sticky-edge' : '') +
                    (col.align ? ` dg__cell--${col.align}` : '') +
                    (col.className ? ` ${col.className}` : '')
                  }
                  style={
                    groupRowHeight
                      ? { ...baseCellStyles[c], '--dg-top': `${groupRowHeight}px` }
                      : baseCellStyles[c]
                  }
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rowCount === 0 ? (
              <tr role="row">
                <td role="gridcell" colSpan={colCount} className="dg__empty">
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
                      <tr role="row" className="dg__row--band">
                        <th
                          role="rowheader"
                          scope="rowgroup"
                          colSpan={colCount}
                          className="dg__band"
                        >
                          {label}
                        </th>
                      </tr>
                    )}
                    <tr
                      role="row"
                      className={'dg__row' + (extra?.className ? ` ${extra.className}` : '')}
                      onDragOver={extra?.onDragOver}
                      onDrop={extra?.onDrop}
                    >
                      {columns.map((col, c) => (
                        <td
                          key={col.key}
                          ref={setCellRef}
                          role="gridcell"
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
                  <tr key={`foot-${ri}`} role="row" className="dg__row--foot">
                    {fr.map((f) => (
                      <td
                        key={f.key}
                        role="gridcell"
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
