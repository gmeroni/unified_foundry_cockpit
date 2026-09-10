// T1 weekly capacity grid for a single area: 12 editable weekly FTE cells per
// resource plus 3 monthly averages and a quarter average (all read-only, plain
// averages of the 4 weeks — see capacity.ts).

import { useCallback, useMemo, useRef, useState } from 'react';
import type { MonthKey, Resource } from '@/domain/types';
import { WEEK_INDICES, WEEKS_PER_MONTH } from '@/domain/period';
import { indexAllocations, monthLabel, resourceMonthlyFTE, weekKey, weekLabel } from '@/engine';
import { formatFte } from '@/lib/format';
import { useData, useQuarterRoster } from '@/state/hooks';
import { useStore } from '@/state/store';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '@/components/DataGrid';
import { FteCell } from '@/components/cells/FteCell';
import { Button, CloseIcon, ConfirmDialog } from '@/components/ui';
import { sequentialTintStyle } from '@/lib/tint';
import { ResourceNameCell } from './ResourceNameCell';
import { bandGroups } from '@/components/bandGroups';

export interface WeeklyCapacityGridProps {
  area: string;
  /** The 3 calendar months of the selected quarter (from quarterMonths()). */
  months: MonthKey[];
  /**
   * The quarter whose roster this grid shows and whose membership the remove
   * button ends. REQUIRED and passed in, not derived from `quarterKeyOf(months[0])`
   * — that derivation is exact today and would stay exact right up until someone
   * hands this grid six months, at which point the rows, the remove and the
   * confirmation copy would all quietly speak for the first quarter only.
   */
  quarterKey: string;
}

export function WeeklyCapacityGrid({ area, months, quarterKey }: WeeklyCapacityGridProps) {
  const data = useData();
  const roster = useQuarterRoster(quarterKey);
  const setAllocation = useStore((s) => s.setAllocation);
  const removeResourceFromQuarter = useStore((s) => s.removeResourceFromQuarter);
  // Every other destructive action in the app confirms through ConfirmDialog;
  // this was the last blocking window.confirm(), with its own OS-chrome look.
  const [pendingRemove, setPendingRemove] = useState<Resource | null>(null);

  const skillById = useMemo(
    () => new Map(data.skillProfiles.map((s) => [s.id, s])),
    [data.skillProfiles],
  );

  const skillNameById = useMemo(
    () => new Map(data.skillProfiles.map((s) => [s.id, s.name])),
    [data.skillProfiles],
  );

  // This QUARTER's roster, narrowed to this area — never `data.resources`, which
  // is everyone the engagement has ever had. Then clustered by skill (in the
  // skill's display order) and by their own order, so same-skill people sit
  // together under a skill band (see the rowGroupLabel passed to the grid below).
  const rows = useMemo(
    () =>
      roster
        .filter((r) => r.area === area)
        .sort((a, b) => {
          const sa = skillById.get(a.skillProfileId)?.order ?? 0;
          const sb = skillById.get(b.skillProfileId)?.order ?? 0;
          return sa - sb || a.order - b.order;
        }),
    [roster, area, skillById],
  );

  // How many quarters each person is staffed in — the one thing the confirm
  // dialog needs and the store cannot tell it. `removeResourceFromQuarter`
  // garbage-collects the `Resource` when it takes away their last membership,
  // so "off this quarter" and "off the engagement" are the same click with two
  // very different outcomes, and the dialog has to say which one it is BEFORE
  // the mutation runs.
  const quartersPerResource = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of data.resourceQuarters) {
      counts.set(m.resourceId, (counts.get(m.resourceId) ?? 0) + 1);
    }
    return counts;
  }, [data.resourceQuarters]);

  const allocIdx = useMemo(() => indexAllocations(data.allocations), [data.allocations]);

  // `FteCell` is React.memo'd; a fresh `onCommit` arrow every render (as this
  // was: `(v) => setAllocation(r.id, wk, v)` built inline inside `render`)
  // would defeat that — the memo's shallow-prop compare would always see a
  // "changed" prop and re-render every cell anyway. So cache one stable callback
  // per (resourceId, weekKey), OUTSIDE the `columns` memo, so its identity
  // survives renders where `columns` itself is rebuilt (e.g. when `allocIdx`
  // changes because some OTHER cell's FTE was edited). `setAllocation` is a
  // Zustand action created once at store-creation time, so it is stable forever.
  //
  // A ref, deliberately. useMemo was tried and traded one lint rule for another:
  // populating the cache then trips react-hooks/immutability, because the Map is
  // a hook argument being mutated. The real fix is to stop needing the cache —
  // give FteCell the ids and one stable onCommit(resourceId, weekKey, value) —
  // which is a change to the memoised cell, not to this file.
  const commitCacheRef = useRef(new Map<string, (v: number) => void>());
  const getAllocationCommit = useCallback(
    (resourceId: string, wk: string) => {
      const key = `${resourceId}|${wk}`;
      let fn = commitCacheRef.current.get(key);
      if (!fn) {
        fn = (v: number) => setAllocation(resourceId, wk, v);
        commitCacheRef.current.set(key, fn);
      }
      return fn;
    },
    [setAllocation],
  );

  // Group header per month, sized to the selected quarter. Any quarter's months
  // work here: a week is keyed `${month}-W${i}`, which carries no quarter, so the
  // COLUMNS are quarter-agnostic. The rows are not — the roster is per quarter,
  // and `quarterKey` rather than `months` is what binds them.
  // The leading span-1 covers the (single) sticky Resource column.
  const groups = useMemo<DataGridGroup[]>(
    () =>
      bandGroups({
        keys: months,
        span: () => WEEKS_PER_MONTH,
        label: monthLabel,
        leading: 1, // the sticky Resource column
      }),
    [months],
  );

  const columns = useMemo<DataGridColumn<Resource>[]>(() => {
    const cols: DataGridColumn<Resource>[] = [
      {
        key: 'resource',
        header: 'Resource',
        sticky: true,
        width: '150px',
        render: (r) => (
          <div className="capacity-grid__resource">
            <ResourceNameCell id={r.id} name={r.name} />
            <Button
              variant="danger-ghost"
              size="sm"
              className="capacity-grid__remove"
              aria-label={`Remove ${r.name}`}
              title={`Remove ${r.name}`}
              onClick={() => setPendingRemove(r)}
            >
              <CloseIcon size={12} />
            </Button>
          </div>
        ),
      },
    ];

    for (const month of months) {
      for (const i of WEEK_INDICES) {
        const wk = weekKey(month, i);
        // `render` calls getAllocationCommit, which reads the per-key callback
        // cache. See the comment on commitCacheRef: it is an idempotent cache, and
        // the real fix is to change FteCell's props, not to drop the memoisation.
        // eslint-disable-next-line react-hooks/refs -- see above
        cols.push({
          key: wk,
          header: weekLabel(wk),
          align: 'right',
          // Tint each cell by allocation so the grid reads as a live heatmap
          // (0 = untinted, 1.0 = strongest wash). Uses the surplus/teal ramp —
          // deliberately NOT the accent, which is the row-hover/interaction hue,
          // so staffing magnitude and "this row is hovered" never collide.
          // 1.0 FTE is a full cell; the surplus/teal ramp is deliberately NOT
          // the accent, which is the row-hover hue — staffing magnitude and
          // "this row is hovered" must never collide. A lower ceiling than the
          // demand grids because these cells also carry an editable number.
          cellStyle: (r) =>
            sequentialTintStyle(allocIdx.get(`${r.id}|${wk}`) ?? 0, 1, 'surplus', 40),
          render: (r) => (
            <FteCell
              value={allocIdx.get(`${r.id}|${wk}`) ?? 0}
              onCommit={getAllocationCommit(r.id, wk)}
              min={0}
              step={0.5}
              ariaLabel={`${r.name} ${monthLabel(month)} ${weekLabel(wk)}`}
            />
          ),
        });
      }
    }

    return cols;
  }, [months, allocIdx, getAllocationCommit]);

  // Footer: team FTE per month (Σ monthly FTE across this area's resources),
  // each total sitting under its month's 4 week columns.
  const footer = useMemo<DataGridFooterCell[]>(() => {
    const cells: DataGridFooterCell[] = [
      { key: 'label', content: 'Team FTE', colSpan: 1, sticky: true, align: 'left' },
    ];
    for (const month of months) {
      const total = rows.reduce((sum, r) => sum + resourceMonthlyFTE(r.id, month, allocIdx), 0);
      cells.push({
        key: `total-${month}`,
        content: formatFte(total),
        colSpan: WEEKS_PER_MONTH,
        align: 'center',
      });
    }
    return cells;
  }, [months, rows, allocIdx]);

  // The quarter goes in the MESSAGE, which is what a screen reader announces
  // when the dialog opens, and deliberately not in the remove button's
  // aria-label — `Remove {name}` is what the suite selects on.
  const isLastQuarter =
    pendingRemove !== null && (quartersPerResource.get(pendingRemove.id) ?? 0) <= 1;
  const removeMessage = pendingRemove
    ? isLastQuarter
      ? `${quarterKey} is the only quarter ${pendingRemove.name} is staffed in, so this takes them off the roster entirely — them and their weekly capacity, everywhere.`
      : `Remove ${pendingRemove.name} from the ${quarterKey} roster? Their ${quarterKey} weekly capacity goes with them, and every other quarter they are staffed in is left exactly as it is.`
    : '';

  return (
    <>
      <DataGrid<Resource>
        columns={columns}
        groups={groups}
        footer={footer}
        rows={rows}
        rowKey={(r) => r.id}
        rowGroupLabel={(r) => skillNameById.get(r.skillProfileId) ?? '—'}
        fit
        dense
      />
      <ConfirmDialog
        open={pendingRemove !== null}
        title={isLastQuarter ? 'Remove from the team' : `Remove from ${quarterKey}`}
        message={removeMessage}
        confirmLabel="Remove"
        danger
        onConfirm={() => {
          if (pendingRemove) removeResourceFromQuarter(pendingRemove.id, quarterKey);
          setPendingRemove(null);
        }}
        onCancel={() => setPendingRemove(null)}
      />
    </>
  );
}

export default WeeklyCapacityGrid;
