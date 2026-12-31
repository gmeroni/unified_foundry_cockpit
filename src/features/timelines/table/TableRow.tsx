'use client';

/**
 * The table's row boxes: a data row, an add row, a group footer and the "Add
 * group" ghost row. Each renders at exactly the entry's height as a flex row whose
 * cell widths come from `--tl-w-<column>` on the pane, so every row lines up with the
 * header and with the Gantt pane's row of the same index.
 *
 * ONE FOCUS STOP PER ROW, ONE ROW HOLDS IT. The cell that is the grid's roving
 * stop carries tabindex 0 (`activeCol`); every other cell is -1. Cells register
 * their elements with the pane so keyboard moves can focus them directly.
 *
 * SOMEONE ELSE ON THIS TASK (RQ-0022): a row another person has selected shows
 * their initials at the end of its name cell, named "<name> is on this task".
 */

import { memo, useState } from 'react';
import type { ReactNode } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { MoreIcon } from '@/components/ui';
import { announce } from '@/lib/announce';
import { TL_STATUS_LABEL, TL_STATUSES } from '@/domain/timelines';
import type { ColumnKey } from '@/features/timelines/state';
import type { AddEntry, AddGroupEntry, FooterEntry, RowEntry } from '../board/rowModel';
import { onTaskLabel } from '../board/presence';
import type { PresenceChip } from '../board/presence';
import { CellView } from './cells';
import { formatEffort, formatPct, formatSpan } from './columns';
import { CellEditor } from './editors';
import { CLICK_TO_EDIT, CLICK_TO_PICK, isEditable } from './editable';
import type { EditOutcome, GridCtx, NavCol } from './gridTypes';

export interface RowShared {
  cols: ColumnKey[];
  ctx: GridCtx;
  collapsible: boolean;
  sortActive: boolean;
  registerCell(key: string, el: HTMLElement | null): void;
  onEditDone(outcome: EditOutcome): void;
  onStartEdit(rowId: string, col: ColumnKey, initial: string | null, pointer?: boolean): void;
  onGripDown(e: ReactPointerEvent<HTMLElement>, rowId: string): void;
  onCheck(rowId: string, e: ReactMouseEvent): void;
  onCellSelect(rowId: string, e: ReactMouseEvent): boolean;
  onMenu(rowId: string, anchor: HTMLElement | { x: number; y: number }): void;
  onAddItem(groupId: string, name: string): void;
  onAddGroup(): void;
}

export interface RowViewProps extends RowShared {
  entry: RowEntry;
  selected: boolean;
  activeCol: NavCol | null;
  editing: { col: ColumnKey; initial: string | null; pointer: boolean } | null;
  error: { col: ColumnKey; reason: string } | null;
  dragging: boolean;
  /** Other people who have this row selected (RQ-0022); undefined for none. */
  others?: readonly PresenceChip[];
  /** 1-based position in the treegrid, header included; large boards render a window (board/rowWindow.ts). */
  rowIndex?: number;
}

function RowViewImpl(p: RowViewProps) {
  const { entry, cols, ctx, selected, activeCol, editing, error, dragging } = p;
  const { row } = entry;
  const group = entry.level === 1;
  const canEdit = ctx.canEdit;

  const cell = (col: ColumnKey) => {
    const editable = isEditable(col, entry, canEdit);
    const derived =
      !entry.leaf &&
      (col === 'start' ||
        col === 'end' ||
        col === 'pct' ||
        col === 'effort' ||
        (col === 'status' && row.statusOverride === null));
    const isEditing = editing?.col === col;
    const msgId = `m-${row.id}-${col}`;
    const hasError = error?.col === col;
    const align =
      col === 'duration' || col === 'daysLeft' || col === 'pct' || col === 'effort' || col === 'ado'
        ? ' is-right'
        : '';
    return (
      // The cell is a grid stop: the pane handles its keys (Enter, F2, typing) on the treegrid.
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events
      <div
        key={col}
        ref={(el) => p.registerCell(`${entry.key}|${col}`, el)}
        role="gridcell"
        tabIndex={activeCol === col ? 0 : -1}
        data-nav-row={entry.key}
        data-nav-col={col}
        data-col={col}
        aria-readonly={!editable || undefined}
        aria-describedby={hasError ? msgId : undefined}
        title={derived ? 'Calculated from sub-items' : undefined}
        className={
          `tl-tcell tl-tcell--${col} focus-ring-inset${align}` +
          (derived ? ' is-derived' : '') +
          (editable ? ' is-editable' : '') +
          (isEditing ? ' is-editing' : '') +
          (hasError ? ' is-invalid' : '')
        }
        onClick={(e) => {
          if (p.onCellSelect(row.id, e)) return;
          if (col === 'num') ctx.openItem(row.id);
          else if (editable && CLICK_TO_EDIT.has(col) && !isEditing)
            p.onStartEdit(row.id, col, null);
          else if (editable && CLICK_TO_PICK.has(col) && !isEditing)
            p.onStartEdit(row.id, col, null, true);
        }}
        onDoubleClick={() => {
          if (editable && !CLICK_TO_EDIT.has(col) && !CLICK_TO_PICK.has(col) && !isEditing)
            p.onStartEdit(row.id, col, null);
        }}
      >
        {isEditing ? (
          <div className="tl-editor">
            <CellEditor
              col={col}
              entry={entry}
              ctx={ctx}
              initial={editing.initial}
              pointer={editing.pointer}
              onDone={p.onEditDone}
              describedBy={hasError ? msgId : undefined}
              error={hasError ? error.reason : null}
            />
          </div>
        ) : (
          <CellView col={col} entry={entry} ctx={ctx} collapsible={p.collapsible} />
        )}
        {col === 'name' && p.others && p.others.length > 0 && !isEditing ? (
          <span
            className="tl-onrow"
            role="img"
            aria-label={onTaskLabel(p.others)}
            title={onTaskLabel(p.others)}
          >
            {p.others.length === 1 ? p.others[0]!.initials : `${p.others[0]!.initials}+`}
          </span>
        ) : null}
        {hasError && !(isEditing && (col === 'start' || col === 'end')) ? (
          <span id={msgId} role="alert" className="tl-cell__msg">
            {error.reason}
          </span>
        ) : null}
      </div>
    );
  };

  const gripDisabled = p.sortActive;
  return (
    // Rows are not stops; their cells are. Right-click opens the row menu for pointer users.
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus
    <div
      role="row"
      aria-rowindex={p.rowIndex}
      aria-level={entry.level}
      aria-posinset={entry.posinset}
      aria-setsize={entry.setsize}
      aria-expanded={entry.hasChildren ? entry.expanded : undefined}
      aria-selected={selected}
      data-row-id={row.id}
      data-level={entry.level}
      className={
        'tl-trow' +
        (group ? ' tl-trow--group' : '') +
        (selected ? ' is-selected' : '') +
        (dragging ? ' is-dragging' : '')
      }
      style={{ height: entry.height }}
      onContextMenu={(e) => {
        e.preventDefault();
        p.onMenu(row.id, { x: e.clientX, y: e.clientY });
      }}
    >
      <div
        ref={(el) => p.registerCell(`${entry.key}|gutter`, el)}
        role="gridcell"
        tabIndex={activeCol === 'gutter' ? 0 : -1}
        data-nav-row={entry.key}
        data-nav-col="gutter"
        className="tl-tcell tl-tcell--gutter focus-ring-inset"
      >
        {canEdit ? (
          <button
            type="button"
            tabIndex={-1}
            className="tl-grip"
            aria-label="Drag to move"
            aria-disabled={gripDisabled || undefined}
            title={gripDisabled ? 'Turn off sorting to drag rows' : 'Drag to move'}
            onPointerDown={(e) => {
              if (gripDisabled) return;
              p.onGripDown(e, row.id);
            }}
            onClick={() => {
              if (gripDisabled)
                announce(
                  'Turn off sorting to drag rows. Alt+\u2191 and Alt+\u2193 still move them.',
                );
            }}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path
                d="M6 3.5h.01M10 3.5h.01M6 8h.01M10 8h.01M6 12.5h.01M10 12.5h.01"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : null}
        <input
          type="checkbox"
          tabIndex={-1}
          className="tl-check-input"
          aria-label={`Select ${row.name}`}
          checked={selected}
          onChange={() => undefined}
          onClick={(e) => p.onCheck(row.id, e)}
        />
      </div>
      {cols.map(cell)}
      <div role="gridcell" className="tl-tcell tl-tcell--menu">
        <button
          type="button"
          tabIndex={-1}
          className="tl-rowmenu focus-ring-inset"
          aria-label={`Row menu for ${row.name}`}
          aria-haspopup="menu"
          onClick={(e) => p.onMenu(row.id, e.currentTarget)}
        >
          <MoreIcon />
        </button>
      </div>
    </div>
  );
}

export const RowView = memo(RowViewImpl);

// ---------------------------------------------------------------------------
// Add row
// ---------------------------------------------------------------------------

export function AddRowView({
  entry,
  groupName,
  activeCol,
  shared,
  showNum,
  rowIndex,
}: {
  entry: AddEntry;
  groupName: string;
  activeCol: NavCol | null;
  shared: RowShared;
  /** As RowViewProps.rowIndex. */
  rowIndex?: number;
  /** False in the Gantt layout, whose grid has no ID track: an empty ID cell there pushed the name cell into the menu track. */
  showNum: boolean;
}) {
  const [text, setText] = useState('');
  return (
    <div
      role="row"
      aria-rowindex={rowIndex}
      className="tl-trow tl-trow--add"
      style={{ height: entry.height }}
    >
      <div role="gridcell" className="tl-tcell tl-tcell--gutter" />
      {showNum ? <div role="gridcell" className="tl-tcell tl-tcell--num" /> : null}
      <div role="gridcell" className="tl-tcell tl-tcell--name tl-tcell--add">
        <svg
          className="tl-add__plus"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <input
          ref={(el) => shared.registerCell(`${entry.key}|name`, el)}
          type="text"
          className="tl-add__input focus-ring-field"
          placeholder="Add item…"
          aria-label={`New item in ${groupName}`}
          data-nav-row={entry.key}
          data-nav-col="name"
          tabIndex={activeCol === 'name' ? 0 : -1}
          maxLength={255}
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.stopPropagation();
              const name = text.trim();
              if (name === '') return;
              shared.onAddItem(entry.groupId, name);
              setText('');
            } else if (e.key === 'Escape' && text !== '') {
              e.stopPropagation();
              setText('');
            }
          }}
        />
      </div>
      <div className="tl-tcell tl-tcell--fill" role="gridcell" />
    </div>
  );
}

export function AddGroupRowView({
  entry,
  activeCol,
  shared,
  showNum,
  rowIndex,
}: {
  entry: AddGroupEntry;
  activeCol: NavCol | null;
  shared: RowShared;
  /** As RowViewProps.rowIndex. */
  rowIndex?: number;
  /** As AddRowView. */
  showNum: boolean;
}) {
  return (
    <div
      role="row"
      aria-rowindex={rowIndex}
      className="tl-trow tl-trow--addgroup"
      style={{ height: entry.height }}
    >
      <div role="gridcell" className="tl-tcell tl-tcell--gutter" />
      {showNum ? <div role="gridcell" className="tl-tcell tl-tcell--num" /> : null}
      <div role="gridcell" className="tl-tcell tl-tcell--name">
        <button
          ref={(el) => shared.registerCell(`${entry.key}|name`, el)}
          type="button"
          className="tl-ghost-add focus-ring-inset"
          data-nav-row={entry.key}
          data-nav-col="name"
          tabIndex={activeCol === 'name' ? 0 : -1}
          onClick={shared.onAddGroup}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path
              d="M8 3v10M3 8h10"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          Add group
        </button>
      </div>
      <div className="tl-tcell tl-tcell--fill" role="gridcell" />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Footer
// ---------------------------------------------------------------------------

function Distribution({ entry }: { entry: FooterEntry }) {
  const { counts, leaves } = entry.rollup;
  const text = TL_STATUSES.map((s) => `${counts[s]} ${TL_STATUS_LABEL[s]}`).join(', ');
  return (
    <span className="tl-dist" role="img" aria-label={text}>
      {leaves > 0
        ? TL_STATUSES.map((s) =>
            counts[s] > 0 ? (
              <span
                key={s}
                className={`tl-dist__seg tl-dist__seg--${s}`}
                style={{ flexGrow: counts[s] }}
              />
            ) : null,
          )
        : null}
    </span>
  );
}

export function FooterRowView({
  entry,
  cols,
  rowIndex,
}: {
  entry: FooterEntry;
  cols: ColumnKey[];
  /** As RowViewProps.rowIndex. */
  rowIndex?: number;
}) {
  const r = entry.rollup;
  const span = formatSpan(r.start, r.end);
  const pct = r.pct === null ? '' : formatPct(r.pct);
  const effort = r.effortTenths === null ? '' : `${formatEffort(r.effortTenths)} MD`;
  const dateCols = cols.includes('start') || cols.includes('end');
  const combined = !dateCols && !cols.includes('pct') && !cols.includes('effort');
  const summary = [span, pct, effort].filter((s) => s !== '').join(' \u00b7 ');
  const startAndEnd = cols.includes('start') && cols.includes('end');
  return (
    <div
      role="row"
      aria-rowindex={rowIndex}
      className="tl-trow tl-trow--footer"
      style={{ height: entry.height }}
    >
      <div role="gridcell" className="tl-tcell tl-tcell--gutter" />
      {cols.map((col) => {
        if (col === 'end' && startAndEnd) return null;
        let content: ReactNode = null;
        if (col === 'name')
          content = combined ? summary : `${r.leaves} ${r.leaves === 1 ? 'item' : 'items'}`;
        else if (col === 'start') content = span;
        else if (col === 'end') content = span;
        else if (col === 'pct') content = pct;
        else if (col === 'effort') content = effort;
        else if (col === 'status') content = <Distribution entry={entry} />;
        // A SPAN, SO THE TEXT TRUNCATES: `.tl-tcell > span` carries the ellipsis, and the
        // Gantt layout's one narrow column holds the whole summary.
        if (typeof content === 'string' && content !== '')
          content = <span title={content}>{content}</span>;
        const right = col === 'pct' || col === 'effort';
        return (
          <div
            key={col}
            role="gridcell"
            className={`tl-tcell tl-tcell--${col}${right ? ' is-right' : ''}`}
            style={
              col === 'start' && startAndEnd
                ? { flexBasis: 'calc(var(--tl-w-start) + var(--tl-w-end))' }
                : undefined
            }
          >
            {content}
          </div>
        );
      })}
      <div role="gridcell" className="tl-tcell tl-tcell--menu" />
    </div>
  );
}
