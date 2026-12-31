// T1 weekly capacity grid for a single area, in the Stripi direction.
//
// SEVENTEEN COLUMNS, NOT THIRTEEN, AND THAT IS THE POINT OF THE REBUILD. Each
// month's four editable weeks are now followed by the month's own average, and
// the quarter average closes the row — so the claim the screen makes ("every
// figure except the week cells computes") is visible beside the cells it is a
// claim about, instead of in a drawer at the bottom of the page.
//
// SEVENTEEN FIT AT 1280, AND DESIGN.md MEASURED IT: this screen gets neither
// an axis dividend nor a height dividend from an ultrawide. Nothing here may
// imply the grid needs 3440 to fit. What width buys it is room INSIDE the
// instrument, which is the `clamp()` on the name column below.
//
// THE NAME COLUMN CLAIMS THE DIVIDEND DESIGN.md MEASURED AND NOTHING TOOK.
// `width: '150px'` is a fixed track: `.dg--fit` is `table-layout: fixed`, so a
// px `<col>` stays 150px whether the grid is 1222 wide or 1800, which is why
// 3440 still rendered "Bruno Castell…". `clamp(150px, 15%, 280px)` is the
// mockup's own `col.c-who { width: 15% }` with a floor and a ceiling: 183px at
// a 1222 grid and 270px at 1800 — the two figures DESIGN.md records, because
// 15% is where they came from. The floor keeps a narrow window readable; the
// ceiling stops the name column eating the dividend at widths past the cap.
//
// NO VALUE TINT ANY MORE, and it is a removal rather than an oversight. Every
// week cell used to carry a teal wash scaled to its own FTE, which spent a hue
// on information the figure already carries and fought the ONE distinction
// that is load-bearing across 204 cells: which of them take a keystroke. That
// distinction is now the only thing drawn — a bordered input against a
// recessed computed ground — and nothing in the grid is tinted except a cell
// booked above one whole person.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { MonthKey } from '@/domain/types';
import { WEEK_INDICES, WEEKS_PER_MONTH } from '@/domain/period';
import { monthLabel, weekKey, weekLabel } from '@/engine';
import { formatFte } from '@/lib/format';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import {
  DataGrid,
  type DataGridColumn,
  type DataGridFooterCell,
  type DataGridGroup,
} from '@/components/DataGrid';
import { FteCell } from '@/components/cells/FteCell';
import { Banner, Button, CloseIcon, ConfirmDialog } from '@/components/ui';
import { ResourceNameCell } from './ResourceNameCell';
import { bandGroups } from '@/components/bandGroups';
import type { AreaSection, PersonRow } from './capacityModel';

export interface WeeklyCapacityGridProps {
  /** This area's people and totals, from capacityModel — never re-derived here. */
  section: AreaSection;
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

/** The name column's track. See the header: this is the ultrawide dividend. */
const NAME_COL = 'clamp(150px, 15%, 280px)';
/** The mockup's own percentages, which are what make seventeen fit at 1280. */
const WEEK_COL = '5.2%';
const AVG_COL = '5.4%';
const QUARTER_COL = '6.4%';

export function WeeklyCapacityGrid({ section, months, quarterKey }: WeeklyCapacityGridProps) {
  const data = useData();
  const setAllocation = useStore((s) => s.setAllocation);
  const removeResourceFromQuarter = useStore((s) => s.removeResourceFromQuarter);
  // Every other destructive action in the app confirms through ConfirmDialog;
  // this was the last blocking window.confirm(), with its own OS-chrome look.
  const [pendingRemove, setPendingRemove] = useState<PersonRow | null>(null);

  const rows = section.people;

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

  // `FteCell` is React.memo'd; a fresh `onCommit` arrow every render (as this
  // was: `(v) => setAllocation(r.id, wk, v)` built inline inside `render`)
  // would defeat that — the memo's shallow-prop compare would always see a
  // "changed" prop and re-render every cell anyway. So cache one stable callback
  // per (resourceId, weekKey), OUTSIDE the `columns` memo, so its identity
  // survives renders where `columns` itself is rebuilt.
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

  // Five leaf columns per month now — four weeks and the average they produce —
  // so a month band bounds its own arithmetic rather than stopping one column
  // short of it. The leading span-1 covers the sticky name column and the
  // trailing one the quarter average, which belongs to no month.
  const groups = useMemo<DataGridGroup[]>(
    () =>
      bandGroups({
        keys: months,
        span: () => WEEKS_PER_MONTH + 1,
        label: monthLabel,
        leading: 1,
        trailing: 1,
      }),
    [months],
  );

  const columns = useMemo<DataGridColumn<PersonRow>[]>(() => {
    const cols: DataGridColumn<PersonRow>[] = [
      {
        key: 'resource',
        header: `${section.area} roster`,
        sticky: true,
        width: NAME_COL,
        render: (r) => (
          <div className="capacity-grid__resource">
            <ResourceNameCell id={r.id} name={r.name} />
            <Button
              variant="destructive-ghost"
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

    // `render` calls getAllocationCommit, which reads the per-key callback
    // cache. See the comment on commitCacheRef: it is an idempotent cache, and
    // the real fix is to change FteCell's props, not to drop the memoisation.
    // The directive sits on the LOOP rather than on the `cols.push` inside it,
    // because the rule reports the callback that may read the ref and the
    // month loop is now that callback.
    // eslint-disable-next-line react-hooks/refs -- see above
    months.forEach((month, mi) => {
      for (const i of WEEK_INDICES) {
        const wk = weekKey(month, i);
        const wi = mi * WEEKS_PER_MONTH + (i - 1);
        cols.push({
          key: wk,
          header: weekLabel(wk),
          align: 'right',
          width: WEEK_COL,
          className: 'cap-grid__wk',
          render: (r) => {
            const cell = r.weeks[wi];
            return (
              <FteCell
                value={cell?.fte ?? 0}
                onCommit={getAllocationCommit(r.id, wk)}
                min={0}
                step={0.5}
                ariaLabel={`${r.name} ${monthLabel(month)} ${weekLabel(wk)}`}
              />
            );
          },
        });
      }
      cols.push({
        key: `${month}-avg`,
        header: 'Avg',
        align: 'right',
        width: AVG_COL,
        className: 'num dg-col--summary cap-grid__ro',
        render: (r) => formatFte(r.months[mi]?.fte ?? 0),
      });
    });

    cols.push({
      key: 'q-avg',
      header: quarterKey,
      align: 'right',
      width: QUARTER_COL,
      className: 'num dg-col--summary cap-grid__ro cap-grid__q',
      render: (r) => formatFte(r.qAvg),
    });

    return cols;
  }, [months, quarterKey, section.area, getAllocationCommit]);

  // The footer foots COLUMN BY COLUMN rather than per month band, which is the
  // whole of the change: a reader can now check one week's total against the
  // four cells above it, and the month average against its own four totals.
  const footer = useMemo<DataGridFooterCell[]>(() => {
    const cells: DataGridFooterCell[] = [
      { key: 'label', content: `${section.area} FTE`, sticky: true, align: 'left' },
    ];
    months.forEach((month, mi) => {
      for (const i of WEEK_INDICES) {
        const wi = mi * WEEKS_PER_MONTH + (i - 1);
        cells.push({
          key: `w-${month}-${i}`,
          content: formatFte(section.weekTotals[wi] ?? 0),
          align: 'right',
        });
      }
      cells.push({
        key: `m-${month}`,
        content: formatFte(section.monthTotals[mi]?.fte ?? 0),
        align: 'right',
        className: 'dg-col--summary cap-grid__ro',
      });
    });
    cells.push({
      key: 'q',
      content: formatFte(section.qAvg),
      align: 'right',
      className: 'dg-col--summary cap-grid__ro cap-grid__q',
    });
    return cells;
  }, [months, section]);

  // A CELL ABOVE ONE WHOLE PERSON IS SAVED AND COUNTED, which is what makes it
  // worth a banner. The mockup draws this as a REJECTED value — its model
  // keeps the typed figure and the averages ignore it. Ours does not:
  // `setAllocation` clamps at zero and not at one, so 1.4 lands in the store,
  // in the footer and in the quarter average. Saying "rejected" would be the
  // comfortable lie; saying the month reads higher than the roster can deliver
  // is the true one, and it is the one that gets the cell fixed.
  const overFull = useMemo(
    () => rows.flatMap((p) => p.weeks.filter((c) => c.overFull).map((cell) => ({ p, cell }))),
    [rows],
  );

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
      {overFull.length > 0 ? (
        <Banner
          className="cap-overfull"
          type="caution"
          title={
            overFull.length === 1
              ? `${overFull[0].p.name}, ${monthLabel(overFull[0].cell.monthKey)} ${overFull[0].cell.label} is above 1 FTE`
              : `${overFull.length} cells in ${section.area} are above 1 FTE`
          }
          detail={
            <>
              A person cannot be more than one full-time equivalent.{' '}
              {overFull
                .slice(0, 4)
                .map(
                  ({ p, cell }) =>
                    `${p.name} ${monthLabel(cell.monthKey)} ${cell.label} at ${formatFte(cell.fte)}`,
                )
                .join('; ')}
              {overFull.length > 4 ? `; and ${overFull.length - 4} more` : ''}. The figure is saved,
              so every average on this page counts it and the month reads higher than the roster can
              deliver.
            </>
          }
        />
      ) : null}

      <DataGrid<PersonRow>
        className="capacity-grid"
        columns={columns}
        groups={groups}
        footer={footer}
        rows={rows}
        rowKey={(r) => r.id}
        rowGroupLabel={(r) => r.skillName}
        ariaLabel={`${section.area} weekly capacity`}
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
