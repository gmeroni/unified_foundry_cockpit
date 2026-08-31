// T1 weekly capacity grid for a single area: 12 editable weekly FTE cells per
// resource plus 3 monthly averages and a quarter average (all read-only, plain
// averages of the 4 weeks — see capacity.ts).

import { useMemo } from 'react';
import type { MonthKey, Resource } from '../../domain/types';
import { WEEK_INDICES, WEEKS_PER_MONTH } from '../../domain/period';
import {
  indexAllocations,
  monthLabel,
  resourceMonthlyFTE,
  weekKey,
  weekLabel,
} from '../../engine/index';
import { formatFte } from '../../lib/format';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '../../components/DataGrid';
import { FteCell } from '../../components/cells/FteCell';
import { Button } from '../../components/ui';
import { ResourceNameCell } from './ResourceNameCell';

export interface WeeklyCapacityGridProps {
  area: string;
  /** The 3 calendar months of the selected quarter (from quarterMonths()). */
  months: MonthKey[];
}

export function WeeklyCapacityGrid({ area, months }: WeeklyCapacityGridProps) {
  const data = useData();
  const setAllocation = useStore((s) => s.setAllocation);
  const removeResource = useStore((s) => s.removeResource);

  const skillById = useMemo(
    () => new Map(data.skillProfiles.map((s) => [s.id, s])),
    [data.skillProfiles],
  );

  const skillNameById = useMemo(
    () => new Map(data.skillProfiles.map((s) => [s.id, s.name])),
    [data.skillProfiles],
  );

  // Cluster resources by skill (in the skill's display order), then by their own
  // order — so same-skill people sit together under a skill band (see the
  // rowGroupLabel passed to the grid below).
  const rows = useMemo(
    () =>
      data.resources
        .filter((r) => r.area === area)
        .sort((a, b) => {
          const sa = skillById.get(a.skillProfileId)?.order ?? 0;
          const sb = skillById.get(b.skillProfileId)?.order ?? 0;
          return sa - sb || a.order - b.order;
        }),
    [data.resources, area, skillById],
  );

  const allocIdx = useMemo(() => indexAllocations(data.allocations), [data.allocations]);

  // Group header per month, sized to the selected quarter (any quarter's
  // months work here — weeks are keyed `${month}-W${i}`, not quarter-bound).
  // The leading span-1 covers the (single) sticky Resource column.
  const groups = useMemo<DataGridGroup[]>(
    () => [
      { label: '', span: 1 },
      ...months.map((m) => ({ label: monthLabel(m), span: WEEKS_PER_MONTH })),
    ],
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
              onClick={() => {
                if (window.confirm(`Remove ${r.name} from the roster?`)) removeResource(r.id);
              }}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
            </Button>
          </div>
        ),
      },
    ];

    for (const month of months) {
      for (const i of WEEK_INDICES) {
        const wk = weekKey(month, i);
        cols.push({
          key: wk,
          header: weekLabel(wk),
          align: 'right',
          // Tint each cell by allocation so the grid reads as a live heatmap
          // (0 = untinted, 1.0 = strongest wash). Uses the surplus/teal ramp —
          // deliberately NOT the accent, which is the row-hover/interaction hue,
          // so staffing magnitude and "this row is hovered" never collide.
          cellStyle: (r) => {
            const v = allocIdx.get(`${r.id}|${wk}`) ?? 0;
            if (v <= 0) return undefined;
            const pct = Math.min(1, v) * 40;
            return { background: `color-mix(in srgb, var(--c-surplus) ${pct}%, transparent)` };
          },
          render: (r) => (
            <FteCell
              value={allocIdx.get(`${r.id}|${wk}`) ?? 0}
              onCommit={(v) => setAllocation(r.id, wk, v)}
              min={0}
              step={0.5}
              ariaLabel={`${r.name} ${monthLabel(month)} ${weekLabel(wk)}`}
            />
          ),
        });
      }
    }

    return cols;
  }, [months, allocIdx, setAllocation, removeResource]);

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

  return (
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
  );
}

export default WeeklyCapacityGrid;
