'use client';

// The Home list's table (design.md §3.2): one row per board with the facts a lead
// scans for, sortable headers, and a row menu.
//
// A PLAIN TABLE WITH STICKY HEADER AND BOARD COLUMN, not the cockpit's DataGrid:
// DataGrid is a cell-editing grid; this is a read-only list whose only controls
// are a link and a menu, and a real <table> gives screen readers the column
// headers for free.
//
// NO DRAG GRIP. Reordering is the row menu's Move up and Move down (the twins the
// design requires beside any drag); they are disabled with their reason while a
// header sort or a search is on, because "up" would not mean what the list shows.
//
// QUOTATION CHIPS NEED NAMES. The summary carries ids; names come only from the
// quotation picker's endpoint, which cockpit writers can read. With names the
// cell shows up to two outline chips then "+N"; without, the quiet count.
//
// EFFORT MD IS PLANNED WORK, NOT MONEY. The sum of leaf effort over every status,
// the commercial strip's "Planned MD" rule (engine summary.ts); "—" when no leaf
// is estimated, and a tooltip counts the leaves with no estimate.

import Link from 'next/link';
import { Menu, Banner, Button, EmptyState } from '@/components/ui';
import type { MenuItem } from '@/components/ui';
import type { TlBoardSummary, TlPerson } from '@/domain/timelines';
import { formatDate } from '@/features/timelines/engine';
import type { DateFormat } from '@/features/timelines/engine';
import { keyContactsOf } from '@/domain/timelines';
import { KeyContactAvatars } from '../ui/KeyContactAvatars';
import { plural } from '../ui/toastModel';
import { formatEffort } from '../table/columns';
import type { HomeSort, HomeSortKey } from './homeModel';
import { boardHref } from './homeModel';

export interface BoardTableProps {
  state: 'loading' | 'error' | 'ready';
  errorMessage?: string;
  onRetry(): void;
  boards: TlBoardSummary[];
  /** The whole shared order, for first/last decisions. */
  orderIds: readonly string[];
  people: ReadonlyMap<string, TlPerson>;
  dateFormat: DateFormat;
  canWrite: boolean;
  showQuotations: boolean;
  quotationNames: ReadonlyMap<string, string> | null;
  sort: HomeSort | null;
  reorderOff: string | null;
  query: string;
  onSort(key: HomeSortKey): void;
  onClearQuery(): void;
  onNew(): void;
  onOpen(b: TlBoardSummary): void;
  onExport(b: TlBoardSummary): void;
  onRename(b: TlBoardSummary): void;
  onDuplicate(b: TlBoardSummary): void;
  onMove(b: TlBoardSummary, dir: 'up' | 'down'): void;
  onArchive(b: TlBoardSummary): void;
  onRestore(b: TlBoardSummary): void;
  onDelete(b: TlBoardSummary): void;
}

const COLUMNS: { key: HomeSortKey; label: string; align?: 'right' }[] = [
  { key: 'name', label: 'Board' },
  { key: 'contacts', label: 'Key contacts' },
  { key: 'dates', label: 'Dates' },
  { key: 'pct', label: '% done' },
  { key: 'overdue', label: 'Overdue', align: 'right' },
  { key: 'due', label: 'Due in 14 d', align: 'right' },
  { key: 'items', label: 'Items', align: 'right' },
  { key: 'effort', label: 'Effort MD', align: 'right' },
];

function FlagIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path
        d="M3 11V1.5M3 2h6.5L8 4.5 9.5 7H3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Total leaf effort in MD (the board table's format), "—" when nothing is estimated. */
function EffortCell({ b }: { b: TlBoardSummary }) {
  const n = b.missingEffortCount;
  const title = n > 0 ? `${plural(n, 'item')} ${n === 1 ? 'has' : 'have'} no estimate` : undefined;
  return (
    <td className={`tl-home__num is-right${b.effortTenths === null ? ' tl-muted' : ''}`}>
      <span title={title}>{b.effortTenths === null ? '\u2014' : formatEffort(b.effortTenths)}</span>
    </td>
  );
}

function SkeletonRows({ cols }: { cols: number }) {
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => (
        <tr key={i} className="tl-home__row tl-home__row--skeleton" aria-hidden="true">
          <td colSpan={cols}>
            <span className="tl-skeleton" style={{ width: `${40 + ((i * 17) % 31)}%` }} />
          </td>
        </tr>
      ))}
    </>
  );
}

export function BoardTable(p: BoardTableProps) {
  const cols = COLUMNS.length + 2 + (p.showQuotations ? 1 : 0);

  const rowMenu = (b: TlBoardSummary): MenuItem[] => {
    const i = p.orderIds.indexOf(b.id);
    const items: MenuItem[] = [];
    items.push({
      id: 'csv',
      label: 'Export CSV',
      onSelect: () => p.onExport(b),
    });
    if (p.canWrite) {
      items.push(
        { id: 'sep1', kind: 'separator' },
        { id: 'rename', label: 'Rename', opensDialog: true, onSelect: () => p.onRename(b) },
        {
          id: 'duplicate',
          label: 'Duplicate\u2026',
          opensDialog: true,
          onSelect: () => p.onDuplicate(b),
        },
        {
          id: 'up',
          label: 'Move up',
          hint: p.reorderOff ?? undefined,
          onSelect: () => (p.reorderOff || i <= 0 ? undefined : p.onMove(b, 'up')),
        },
        {
          id: 'down',
          label: 'Move down',
          hint: p.reorderOff ?? undefined,
          onSelect: () =>
            p.reorderOff || i < 0 || i >= p.orderIds.length - 1 ? undefined : p.onMove(b, 'down'),
        },
        b.archived
          ? { id: 'restore', label: 'Restore board', onSelect: () => p.onRestore(b) }
          : { id: 'archive', label: 'Archive board', onSelect: () => p.onArchive(b) },
        {
          id: 'delete',
          label: 'Delete board\u2026',
          tone: 'danger',
          opensDialog: true,
          onSelect: () => p.onDelete(b),
        },
      );
    }
    return items;
  };

  return (
    <div className="tl-home__tablewrap">
      {p.state === 'error' ? (
        <Banner
          type="critical"
          title="The board list did not load. Nothing you saved is affected."
          detail={p.errorMessage}
          action={
            <Button size="sm" variant="secondary" onClick={p.onRetry}>
              Retry
            </Button>
          }
        />
      ) : null}
      <table
        className="tl-home__table"
        aria-busy={p.state === 'loading' || undefined}
        aria-label="Boards"
      >
        <thead>
          <tr>
            {COLUMNS.map((c) => {
              const active = p.sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  className={`tl-home__th${c.key === 'name' ? ' tl-home__th--board' : ''}${c.key === 'contacts' ? ' tl-home__th--wrap' : ''}${c.align === 'right' ? ' is-right' : ''}`}
                  aria-sort={
                    active ? (p.sort?.direction === 'asc' ? 'ascending' : 'descending') : undefined
                  }
                >
                  <button type="button" className="tl-home__sort" onClick={() => p.onSort(c.key)}>
                    {c.label}
                    <span className="tl-home__sortmark" aria-hidden="true">
                      {active ? (p.sort?.direction === 'asc' ? '\u2191' : '\u2193') : ''}
                    </span>
                  </button>
                </th>
              );
            })}
            {p.showQuotations ? (
              <th scope="col" className="tl-home__th">
                Quotations
              </th>
            ) : null}
            <th scope="col" className="tl-home__th tl-home__th--menu">
              <span className="tl-sr">Board actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {p.state === 'loading' && p.boards.length === 0 ? <SkeletonRows cols={cols} /> : null}
          {p.boards.map((b) => {
            const contacts = keyContactsOf(b).map((c) => ({
              label: c.label,
              person: p.people.get(c.personId) ?? null,
            }));
            const names = b.quotationIds
              .map((id) => p.quotationNames?.get(id))
              .filter((n): n is string => n !== undefined);
            return (
              <tr key={b.id} className={`tl-home__row${b.archived ? ' is-archived' : ''}`}>
                <th scope="row" className="tl-home__board">
                  <Link href={boardHref(b.id)} className="tl-home__link">
                    {b.name}
                  </Link>
                  {b.archived ? <span className="tl-chip tl-chip--quiet">Archived</span> : null}
                </th>
                <td>
                  {contacts.length > 0 ? (
                    <KeyContactAvatars contacts={contacts} />
                  ) : (
                    <span className="tl-muted">Not set</span>
                  )}
                </td>
                <td className="tl-home__num">
                  {b.start && b.end ? (
                    `${formatDate(b.start, p.dateFormat)} \u2013 ${formatDate(b.end, p.dateFormat)}`
                  ) : (
                    <span className="tl-muted">No dates</span>
                  )}
                </td>
                <td>
                  <span className="tl-home__pct">
                    <span className="meter tl-home__meter" aria-hidden="true">
                      <span className="meter__seg" style={{ width: `${b.pct}%` }} />
                    </span>
                    <span className="tl-home__num">{b.pct}%</span>
                  </span>
                </td>
                <td
                  className={`tl-home__num is-right${b.overdueCount > 0 ? ' is-late' : ' tl-muted'}`}
                >
                  {b.overdueCount > 0 ? (
                    <span className="tl-home__late">
                      <FlagIcon />
                      {b.overdueCount}
                    </span>
                  ) : (
                    '0'
                  )}
                </td>
                <td className="tl-home__num is-right">{b.dueIn14Count}</td>
                <td className="tl-home__num is-right">{b.leafCount}</td>
                <EffortCell b={b} />
                {p.showQuotations ? (
                  <td>
                    {names.length > 0 ? (
                      <span className="tl-home__chips">
                        {names.slice(0, 2).map((n) => (
                          <span key={n} className="tl-chip">
                            {n}
                          </span>
                        ))}
                        {names.length > 2 ? (
                          <span className="tl-chip tl-chip--quiet">+{names.length - 2}</span>
                        ) : null}
                      </span>
                    ) : b.quotationIds.length > 0 ? (
                      <span className="tl-muted">{b.quotationIds.length} linked</span>
                    ) : (
                      <span className="tl-muted">{'\u2014'}</span>
                    )}
                  </td>
                ) : null}
                <td className="tl-home__menu">
                  <Menu
                    label={`Actions for ${b.name}`}
                    triggerTitle={`Actions for ${b.name}`}
                    items={[
                      {
                        id: 'open',
                        label: 'Open',
                        onSelect: () => p.onOpen(b),
                      },
                      ...rowMenu(b),
                    ]}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {p.state === 'ready' && p.boards.length === 0 ? (
        p.query.trim() !== '' ? (
          <EmptyState
            title={`No board matches \u201c${p.query.trim()}\u201d`}
            hint="Check the spelling, or show archived boards."
            action={
              <Button size="sm" variant="secondary" onClick={p.onClearQuery}>
                Clear search
              </Button>
            }
          />
        ) : p.canWrite ? (
          <EmptyState
            title="No boards yet"
            hint="A board is one plan: groups of items on a timeline. Create one, or ask an admin to import the UF projects."
            action={<Button onClick={p.onNew}>New project plan</Button>}
          />
        ) : (
          <EmptyState title="No boards yet" hint="Boards appear here when a writer creates them." />
        )
      ) : null}
    </div>
  );
}
