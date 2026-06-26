import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import './DataGrid.css';

export interface DataGridColumn {
  key: string;
  header: ReactNode;
  /** Optional group label; contiguous columns sharing a group are spanned. */
  group?: string;
  width?: number;
  align?: 'left' | 'right' | 'center';
}

export interface DataGridProps<T> {
  columns: DataGridColumn[];
  rows: T[];
  rowKey: (row: T) => string;
  /** Sticky first-column content (row label). */
  rowHeader?: (row: T) => ReactNode;
  /** Each view renders its own cell (often an editable cell component). */
  renderCell: (row: T, columnKey: string) => ReactNode;
  /** Optional, for grids using the built-in text-edit affordance. */
  onCellCommit?: (rowKey: string, columnKey: string, rawValue: string) => void;
  /** Sticky header row + sticky row-header column. Default true. */
  stickyHeader?: boolean;
  /** Rendered in the body when there are no rows. */
  emptyState?: ReactNode;
  /** Optional className on the scroll container. */
  className?: string;
}

interface GroupSpan {
  label: string;
  span: number;
}

/** Build contiguous group spans for the optional second header row. */
function computeGroups(columns: DataGridColumn[]): GroupSpan[] | null {
  if (!columns.some((c) => c.group)) return null;
  const spans: GroupSpan[] = [];
  for (const col of columns) {
    const label = col.group ?? '';
    const last = spans[spans.length - 1];
    if (last && last.label === label) {
      last.span += 1;
    } else {
      spans.push({ label, span: 1 });
    }
  }
  return spans;
}

export function DataGrid<T>({
  columns,
  rows,
  rowKey,
  rowHeader,
  renderCell,
  stickyHeader = true,
  emptyState,
  className,
}: DataGridProps<T>) {
  const groups = computeGroups(columns);
  const colCount = columns.length;
  const rowCount = rows.length;
  const tableRef = useRef<HTMLTableElement>(null);

  // Focused cell coordinate (row index, col index) for roving tabindex.
  const [focus, setFocus] = useState<{ r: number; c: number }>({ r: 0, c: 0 });

  // Keep focus coordinate in bounds when data shape changes.
  useEffect(() => {
    setFocus((prev) => ({
      r: Math.min(prev.r, Math.max(0, rowCount - 1)),
      c: Math.min(prev.c, Math.max(0, colCount - 1)),
    }));
  }, [rowCount, colCount]);

  const focusCell = useCallback((r: number, c: number) => {
    const sel = `[data-cell="${r}-${c}"]`;
    const el = tableRef.current?.querySelector<HTMLElement>(sel);
    el?.focus();
  }, []);

  const onCellKeyDown = (
    e: KeyboardEvent<HTMLTableCellElement>,
    r: number,
    c: number,
  ) => {
    let nr = r;
    let nc = c;
    switch (e.key) {
      case 'ArrowRight':
        nc = Math.min(colCount - 1, c + 1);
        break;
      case 'ArrowLeft':
        nc = Math.max(0, c - 1);
        break;
      case 'ArrowDown':
        nr = Math.min(rowCount - 1, r + 1);
        break;
      case 'ArrowUp':
        nr = Math.max(0, r - 1);
        break;
      case 'Home':
        nc = 0;
        break;
      case 'End':
        nc = colCount - 1;
        break;
      default:
        return; // let inputs etc. handle other keys
    }
    // Only intercept when navigation would move; don't fight inner inputs that
    // rely on Left/Right for caret movement is acceptable here since cells own
    // focus and inner inputs receive focus directly when clicked.
    if (nr === r && nc === c) return;
    e.preventDefault();
    // Move DOM focus; the target cell's onFocus updates the roving coordinate.
    focusCell(nr, nc);
  };

  const alignClass = (a?: DataGridColumn['align']) =>
    a ? ` dg__cell--${a}` : ' dg__cell--right';

  return (
    <div className={'dg__scroll' + (className ? ` ${className}` : '')}>
      <table
        ref={tableRef}
        role="grid"
        className={'dg' + (stickyHeader ? ' dg--sticky' : '')}
      >
        <thead>
          {groups && (
            <tr className="dg__head-group">
              <th
                className="dg__group dg__corner"
                scope="col"
                aria-hidden="true"
              />
              {groups.map((g, i) => (
                <th
                  key={`g-${i}-${g.label}`}
                  className="dg__group"
                  colSpan={g.span}
                  scope="colgroup"
                >
                  {g.label}
                </th>
              ))}
            </tr>
          )}
          <tr className={groups ? 'dg__head-grouped' : 'dg__head-flat'}>
            <th className="dg__colhead dg__corner" scope="col" />
            {columns.map((col) => (
              <th
                key={col.key}
                className="dg__colhead"
                scope="col"
                style={col.width ? { width: col.width } : undefined}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rowCount === 0 ? (
            <tr>
              <td className="dg__empty" colSpan={colCount + 1}>
                {emptyState ?? 'No data.'}
              </td>
            </tr>
          ) : (
            rows.map((row, r) => {
              const key = rowKey(row);
              return (
                <tr key={key} className="dg__row">
                  <th className="dg__rowhead" scope="row">
                    {rowHeader ? rowHeader(row) : null}
                  </th>
                  {columns.map((col, c) => {
                    const isFocused = focus.r === r && focus.c === c;
                    return (
                      <td
                        key={col.key}
                        role="gridcell"
                        className={'dg__cell' + alignClass(col.align)}
                        data-cell={`${r}-${c}`}
                        data-row={key}
                        data-col={col.key}
                        tabIndex={isFocused ? 0 : -1}
                        onFocus={() => setFocus({ r, c })}
                        onKeyDown={(e) => onCellKeyDown(e, r, c)}
                      >
                        {renderCell(row, col.key)}
                      </td>
                    );
                  })}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

export default DataGrid;
