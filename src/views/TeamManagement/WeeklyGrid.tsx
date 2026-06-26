import { useMemo } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import { PctCell } from '../../components/cells';
import { formatPct } from '../../lib/format';
import type { Allocation, Resource } from '../../domain/types';
import {
  allocationIndex,
  allocationKey,
  monthBandLabel,
  orderResources,
  resourceAverage,
  weekShortLabel,
} from './helpers';

export const AVG_COL = '__avg';

export interface WeeklyGridProps {
  resources: Resource[];
  allocations: Allocation[];
  weeks: { weekKey: string; monthKey: string }[];
  onCommit: (resourceId: string, weekKey: string, pct: number) => void;
}

export function WeeklyGrid({
  resources,
  allocations,
  weeks,
  onCommit,
}: WeeklyGridProps) {
  const columns = useMemo<DataGridColumn[]>(() => {
    const weekCols: DataGridColumn[] = weeks.map((w) => ({
      key: w.weekKey,
      header: weekShortLabel(w.weekKey),
      group: monthBandLabel(w.monthKey),
      align: 'center',
    }));
    return [
      ...weekCols,
      { key: AVG_COL, header: 'Avg', group: 'Quarter', align: 'right' },
    ];
  }, [weeks]);

  const index = useMemo(() => allocationIndex(allocations), [allocations]);
  const weekKeys = useMemo(() => weeks.map((w) => w.weekKey), [weeks]);
  const rows = useMemo(() => orderResources(resources), [resources]);

  return (
    <DataGrid<Resource>
      className="tm-grid"
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      rowHeader={(r) => (
        <span className={r.active ? '' : 'tm-grid__rowname--inactive'}>
          {r.name}
        </span>
      )}
      renderCell={(r, columnKey) => {
        if (columnKey === AVG_COL) {
          const avg = resourceAverage(r.id, weekKeys, index);
          return <span className="tm-grid__avg">{formatPct(avg)}</span>;
        }
        const value = index.get(allocationKey(r.id, columnKey)) ?? 0;
        return (
          <PctCell
            value={value}
            disabled={!r.active}
            onCommit={(n) => onCommit(r.id, columnKey, n)}
          />
        );
      }}
    />
  );
}

export default WeeklyGrid;
