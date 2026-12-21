'use client';

/**
 * The Gantt's one dependency layer: an aria-hidden SVG under the bars and over
 * the gridlines (design.md §4.5). The drawer's Dependencies tab is its text
 * twin, so nothing here needs a name.
 *
 * THE ACTIVE BAR IS AN EXTERNAL CELL, NOT A PROP. Hovering or focusing a bar
 * re-renders this layer alone: the hovered bar's arrows switch to the active
 * ink at 2px and are moved last in the SVG so they paint over the rest; other
 * arrows do not dim. Routing (`arrows`) is memoised by the pane and does not
 * change on hover.
 *
 * STRICT LINKS ARE 2px, the rest 1px. The width is set on the path itself
 * (`strokeWidth`), not by a class, so it holds whatever gantt.css says; the
 * active and violated treatments keep their own rules (active is 2px anyway,
 * violated stays dashed).
 */

import { memo, useMemo, useSyncExternalStore } from 'react';
import type { ArrowGeom } from './arrows';
import type { Cell } from './ganttApi';

export interface GanttArrowsProps {
  arrows: readonly ArrowGeom[];
  width: number;
  height: number;
  active: Cell<string | null>;
}

export const GanttArrows = memo(function GanttArrows({
  arrows,
  width,
  height,
  active,
}: GanttArrowsProps) {
  const id = useSyncExternalStore(active.subscribe, active.get, active.get);
  const ordered = useMemo(() => {
    if (id === null) return arrows;
    const on = (a: ArrowGeom): boolean => a.from === id || a.to === id;
    return [...arrows.filter((a) => !on(a)), ...arrows.filter(on)];
  }, [arrows, id]);

  return (
    <svg
      className="tl-gantt__arrows"
      aria-hidden="true"
      focusable="false"
      width={width}
      height={height}
    >
      {ordered.map((a) => {
        const on = id !== null && (a.from === id || a.to === id);
        return (
          <g
            key={a.id}
            className={`tl-link${on ? ' tl-link--active' : ''}${a.violated ? ' tl-link--violated' : ''}`}
            data-link={a.id}
            data-strictness={a.strict === true ? 'strict' : 'flexible'}
          >
            <path
              className="tl-link__line"
              d={a.d}
              style={{ strokeWidth: a.strict === true ? 2 : 1 }}
            />
            <polygon className="tl-link__head" points={a.head} />
          </g>
        );
      })}
    </svg>
  );
});
