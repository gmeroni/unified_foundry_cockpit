'use client';

/**
 * Read views of the table's cells (design.md sections 5.2 and 5.4). Pure
 * rendering from a row entry and the grid context; editors are in editors.tsx.
 * Dependencies and Successors share one read-only cell that opens the drawer;
 * links are edited there, never in the grid.
 *
 * DERIVED VALUES ARE MUTED, NOT EDITABLE. A container's dates, percent, effort
 * and status come from its leaves; the row passes `is-derived` and a title, and
 * these views just print what `entry.d` holds (which is the filtered roll-up
 * while a filter is on).
 */

import type { CSSProperties } from 'react';
import { ChevronIcon } from '@/components/ui';
import {
  STATUS_HUE,
  formatDate,
  iterationPath,
  rowSprintDate,
  sprintLabel,
} from '@/features/timelines/engine';
import type { ColumnKey } from '@/features/timelines/state';
import { useFindMarks } from '../board/findContext';
import { findSegments } from '../board/findModel';
import type { RowEntry } from '../board/rowModel';
import { Avatar } from '../ui/Avatar';
import { FlagIcon, StatusBadge } from '../ui/StatusBadge';
import {
  adoUrl,
  columnText,
  dependencyText,
  formatDaysLeft,
  formatDuration,
  formatEffort,
  formatPct,
  highlightSegments,
  predecessorSummary,
} from './columns';
import type { PredecessorItem } from './columns';
import type { GridCtx } from './gridTypes';

function Highlight({ text, needle }: { text: string; needle: string }) {
  // In-app find (board/findModel.ts) marks over the toolbar filter's marks.
  const find = useFindMarks();
  const finding = find.needle !== '';
  const parts = finding ? findSegments(text, find.needle) : highlightSegments(text, needle);
  return (
    <>
      {parts.map((p, i) =>
        p.hit ? (
          <mark key={i} className={finding ? 'tl-find-hit' : undefined}>
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function NameCell({
  entry,
  ctx,
  collapsible,
}: {
  entry: RowEntry;
  ctx: GridCtx;
  collapsible: boolean;
}) {
  const { row, level } = entry;
  const group = level === 1;
  const count = group ? (ctx.leafCount.get(row.id) ?? 0) : 0;
  return (
    <div
      className={`tl-name tl-name--l${level}${entry.hasChildren && level > 1 ? ' is-container' : ''}`}
      style={{ '--tl-level': level } as CSSProperties}
    >
      <span className="tl-name__guides" aria-hidden="true" />
      {entry.hasChildren ? (
        <button
          type="button"
          tabIndex={-1}
          className="tl-chevron focus-ring-inset"
          aria-expanded={entry.expanded}
          aria-label={`${entry.expanded ? 'Collapse' : 'Expand'} ${row.name}`}
          disabled={!collapsible}
          onClick={(e) => {
            e.stopPropagation();
            ctx.toggleCollapsed(row.id);
          }}
        >
          <ChevronIcon dir="right" size={12} />
        </button>
      ) : (
        <span className="tl-chevron-spacer" aria-hidden="true" />
      )}
      {group ? (
        <span
          className="tl-swatch"
          aria-hidden="true"
          style={{ background: row.color ? `var(--${row.color})` : 'var(--tl-group-8)' }}
        />
      ) : null}
      {row.milestone ? (
        <svg
          className="tl-name__ms"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          aria-label="Milestone"
          role="img"
        >
          <path
            d="M8 1.5L14.5 8 8 14.5 1.5 8z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      ) : null}
      <span className="tl-name__text">
        <Highlight text={row.name} needle={ctx.filterText} />
      </span>
      {group ? <span className="tl-name__count"> · {count}</span> : null}
    </div>
  );
}

function PersonCell({ id, ctx }: { id: string | null; ctx: GridCtx }) {
  const p = id ? (ctx.people.get(id) ?? null) : null;
  if (!id) return null;
  const full = p ? p.name.trim() || p.name : 'Former user';
  return (
    <span className="tl-person">
      <Avatar person={p} size={20} />
      <span className="tl-person__name" title={full}>
        <Highlight text={full} needle="" />
      </span>
    </span>
  );
}

/** 12px padlock after a strict link; the visually hidden word carries it for screen readers. */
function LockGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect
        x="3"
        y="7"
        width="10"
        height="7"
        rx="1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * The Dependencies and Successors cells: a read-only button listing the links
 * ("#4 FS, #7 SS" then "+N") that opens the item drawer, where the Dependency
 * editor lives. The accessible name is the full list, from `columnText`.
 */
function DepsCell({
  col,
  entry,
  ctx,
  items,
}: {
  col: 'predecessors' | 'successors';
  entry: RowEntry;
  ctx: GridCtx;
  items: readonly PredecessorItem[];
}) {
  if (items.length === 0) return null;
  const { shown, more } = predecessorSummary(items);
  const label = col === 'predecessors' ? 'Dependencies' : 'Successors';
  return (
    <button
      type="button"
      tabIndex={-1}
      className="tl-preds focus-ring-inset"
      aria-label={`${label}: ${columnText(col, entry, ctx)}. Open details.`}
      onClick={(e) => {
        e.stopPropagation();
        ctx.openItem(entry.row.id);
      }}
    >
      {shown.map((p, i) => (
        <span
          key={`${p.num}-${p.type}-${i}`}
          className={p.violated ? 'tl-late tl-preds__item' : 'tl-preds__item'}
        >
          {dependencyText(p)}
          {p.strict ? (
            <span className="tl-preds__lock">
              <LockGlyph />
              <span className="tl-sr"> strict</span>
            </span>
          ) : null}
          {p.violated ? (
            <span className="tl-preds__flag">
              <FlagIcon />
              <span className="tl-sr"> Not met</span>
            </span>
          ) : null}
          {i < shown.length - 1 ? ',' : ''}
        </span>
      ))}
      {more > 0 ? <span className="tl-preds__more">+{more}</span> : null}
    </button>
  );
}

export function CellView({
  col,
  entry,
  ctx,
  collapsible,
}: {
  col: ColumnKey;
  entry: RowEntry;
  ctx: GridCtx;
  collapsible: boolean;
}) {
  const { row, d } = entry;
  switch (col) {
    case 'num':
      return (
        <span className="tl-num">
          <Highlight text={`#${row.num}`} needle="" />
        </span>
      );
    case 'name':
      return <NameCell entry={entry} ctx={ctx} collapsible={collapsible} />;
    case 'owner':
      return <PersonCell id={row.ownerId} ctx={ctx} />;
    case 'coOwner':
      return <PersonCell id={row.coOwnerId} ctx={ctx} />;
    case 'status':
      return (
        <StatusBadge
          status={d.status}
          late={d.late}
          auto={!entry.leaf && row.statusOverride === null}
          compact={ctx.compactStatus}
          hue={ctx.colourBy === 'status' ? STATUS_HUE[d.status].key : undefined}
        />
      );
    case 'start':
      return <span>{formatDate(d.start, ctx.dateFormat)}</span>;
    case 'end':
      return (
        <span className={d.late ? 'tl-late' : undefined}>{formatDate(d.end, ctx.dateFormat)}</span>
      );
    case 'duration':
      return <span>{formatDuration(d.durationDays)}</span>;
    case 'daysLeft': {
      const dl = d.status === 'done' ? { text: '', late: false } : formatDaysLeft(d.daysLeft);
      return dl.late ? (
        <span className="tl-late">
          {dl.text}
          <span className="tl-late__word"> late</span>
        </span>
      ) : (
        <span>{dl.text}</span>
      );
    }
    case 'pct':
      return <span>{formatPct(d.pct)}</span>;
    case 'effort':
      return <span>{formatEffort(d.effortTenths)}</span>;
    case 'predecessors':
      return <DepsCell col={col} entry={entry} ctx={ctx} items={ctx.predsOf.get(row.id) ?? []} />;
    case 'successors':
      return <DepsCell col={col} entry={entry} ctx={ctx} items={ctx.succsOf.get(row.id) ?? []} />;
    case 'tags': {
      const tags = row.tags;
      if (tags.length === 0) return null;
      return (
        <span className="tl-tags">
          {tags.slice(0, 2).map((t) => (
            <span key={t} className="tl-chip">
              <Highlight text={t} needle={ctx.filterText} />
            </span>
          ))}
          {tags.length > 2 ? <span className="tl-preds__more">+{tags.length - 2}</span> : null}
        </span>
      );
    }
    case 'ado': {
      if (row.adoId === null) return null;
      const url = adoUrl(ctx.adoBaseUrl, row.adoId);
      return url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={-1}
          className="tl-ado"
          aria-label={`ADO ${row.adoId}, opens in a new tab`}
          onClick={(e) => e.stopPropagation()}
        >
          <Highlight text={String(row.adoId)} needle="" />
          <svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path
              d="M6 3H3v10h10v-3M9 2.5h4.5V7M13.5 2.5L7.5 8.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </a>
      ) : (
        <span>
          <Highlight text={String(row.adoId)} needle="" />
        </span>
      );
    }
    case 'sprint': {
      // The sprint the row STARTS in (RQ-0005); the title is the full ADO path once a pattern is set.
      const at = rowSprintDate(d);
      return (
        <span title={iterationPath(at, ctx.iterationPattern) ?? undefined}>
          {sprintLabel(at) ?? ''}
        </span>
      );
    }
    case 'devops':
      return null;
  }
}
