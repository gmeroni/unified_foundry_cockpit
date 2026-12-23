'use client';

/**
 * The Gantt's shared bar tooltip (design.md §4.6, copy §11.10): one card for
 * the whole pane, opened for whichever bar the tip cell names. Subscribing to
 * that cell here, not in the pane, means a hover re-renders this card and
 * nothing else; the facts are computed only for the bar being shown.
 */

import { useMemo, useSyncExternalStore } from 'react';
import { useBoard, useWorkspace } from '@/features/timelines/state';
import type { RowModel } from '../board/rowModel';
import { Tooltip } from '../ui/Tooltip';
import { tooltipLines } from './describe';
import type { Cell, TipTarget } from './ganttApi';
import { tipFacts } from './paneModel';

export interface GanttTipProps {
  tip: Cell<TipTarget | null>;
  hover: Cell<boolean>;
  model: RowModel;
  baselineId: string | null;
}

export function GanttTip({ tip, hover, model, baselineId }: GanttTipProps) {
  const target = useSyncExternalStore(tip.subscribe, tip.get, tip.get);
  const rows = useBoard((s) => s.rows);
  const deps = useBoard((s) => s.deps);
  const derived = useBoard((s) => s.derived);
  const violated = useBoard((s) => s.violated);
  const critical = useBoard((s) => s.critical);
  const baselineRows = useBoard((s) => s.baselineRows);
  const baselines = useBoard((s) => s.baselines);
  const tree = useBoard((s) => s.tree);
  const today = useBoard((s) => s.today);
  const board = useBoard((s) => s.board);
  const people = useWorkspace((s) => s.people);
  const rowId = target?.rowId ?? null;

  const content = useMemo(() => {
    if (rowId === null) return null;
    const facts = tipFacts(
      rowId,
      model,
      { rows, deps, derived, violated, critical, baselineRows, baselines, tree, today, board },
      people,
      baselineId,
    );
    return facts ? tooltipLines(facts, today) : null;
  }, [
    rowId,
    model,
    rows,
    deps,
    derived,
    violated,
    critical,
    baselineRows,
    baselines,
    tree,
    today,
    board,
    people,
    baselineId,
  ]);

  return (
    <Tooltip
      anchor={content ? (target?.el ?? null) : null}
      onPointerEnter={() => hover.set(true)}
      onPointerLeave={() => hover.set(false)}
    >
      {content && (
        <>
          <p className="tl-tip__title">{content.title}</p>
          {content.lines.map((l, i) => (
            <p key={i} className={`tl-tip__line${l.tone === 'late' ? ' tl-tip__line--late' : ''}`}>
              {l.text}
            </p>
          ))}
        </>
      )}
    </Tooltip>
  );
}
