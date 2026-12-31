'use client';

// The "Show levels" button group, 1 2 3 (design.md §3.3 on the board, §3.2 on
// Portfolio). ONE COMPONENT FOR BOTH SURFACES so the markup, labels and pressed
// styling cannot drift: `tl-levelbtn` buttons inside `tl-toolbar__levels`, styled
// in timelines.css. Presentational only: the caller works out which level is shown
// (`shownLevel` in Board/levels.ts, null when the rows are mixed and no button is
// pressed) and what a press writes. A visible "Levels" label names the group
// (design.md §3.3 draws "Levels 1 2 3"); the group keeps "Show levels" as its name.

import type { ShownLevel } from '../board/levels';

export function LevelButtons({
  level,
  onLevel,
  disabled = false,
}: {
  level: ShownLevel | null;
  onLevel(n: ShownLevel): void;
  disabled?: boolean;
}) {
  return (
    <div className="tl-toolbar__levels" role="group" aria-label="Show levels">
      <span className="tl-toolbar__levels-label" aria-hidden="true">
        Levels
      </span>
      {([1, 2, 3] as const).map((n) => (
        <button
          key={n}
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--sm tl-levelbtn"
          aria-pressed={level === n}
          aria-label={`Show level ${n}`}
          title={`Show level ${n}`}
          disabled={disabled}
          onClick={() => onLevel(n)}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
