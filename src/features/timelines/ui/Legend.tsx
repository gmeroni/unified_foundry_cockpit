'use client';

/**
 * The Gantt legend (design.md §6.10, copy §11.11): every encoding the chart
 * uses, each swatch drawn with the REAL Gantt classes inside `.tl-legend`
 * (which points `--tl-bar` at the muted ink), so a swatch can never disagree
 * with a bar. Gantt/legend.ts holds the rows and their classes;
 * legend.test.ts checks each class against gantt.css.
 *
 * THE DEPENDENCY ROW IS TWO: legend.ts keeps one 'link' row, and here it is
 * drawn as a strict line (2px, the successor keeps the gap) and a flexible one
 * (1px, it moves only when the link breaks), the same weights the arrows use.
 * Record-only links are drawn flexible, so the flexible sample covers them.
 *
 * TWO MOUNTS. As a popover (default) the toolbar or View menu opens it with
 * `popoverTarget={id}` (`popover="auto"`: light dismiss and Esc for free). With
 * `inline` it is a plain block, which the Gantt pane prints above the grid.
 *
 * THE COLOURS FOLLOW THE MODE (RQ-0006). Under the shape rows a "Colour: …"
 * section lists `colourItems(mode, groups)`: the four status hues, each level-1
 * group by name, or a one-line note for None. In the Table layout there are no
 * bars to decode, so the toolbar passes `shapes={false}` and only the colours
 * (and Late, which is the table's flag too) are listed.
 */

import { useId } from 'react';
import type { CSSProperties } from 'react';
import type { ColourMode, LegendGroup } from '@/features/timelines/engine';
import { FlagGlyph } from '../gantt/glyphs';
import { COLOUR_HEADING, LEGEND_ITEMS, colourItems } from '../gantt/legend';
import type { LegendSwatch } from '../gantt/legend';

export interface LegendProps {
  /** The popover's id, for the trigger's `popoverTarget`. */
  id?: string;
  /** Render as a plain block (print) instead of a popover. */
  inline?: boolean;
  /** The person's Colour by mode; the colour rows follow it. */
  mode?: ColourMode;
  /** The board's level-1 groups, for Group mode's rows. */
  groups?: readonly LegendGroup[];
  /** Draw the Gantt shape rows (false in the Table layout: no bars there). */
  shapes?: boolean;
}

/** Legend.tsx draws legend.ts's 'link' row as these two. */
type Swatch2 = LegendSwatch | 'strict';
interface Row {
  key: string;
  swatch: Swatch2;
  label: string;
}

const LINK_ROWS: readonly Row[] = [
  { key: 'strict', swatch: 'strict', label: 'Strict dependency: the successor keeps the gap' },
  {
    key: 'link',
    swatch: 'link',
    label: 'Flexible dependency: the successor moves only when the link breaks',
  },
];

const ROWS: readonly Row[] = LEGEND_ITEMS.flatMap((i): readonly Row[] =>
  i.swatch === 'link' ? LINK_ROWS : [{ key: i.swatch, swatch: i.swatch, label: i.label }],
);

const half = { ['--tl-pct' as string]: '50%' } as CSSProperties;

function Swatch({ kind }: { kind: Swatch2 }) {
  switch (kind) {
    case 'todo':
      return <span className="tl-bar tl-bar--todo" />;
    case 'prog':
      return (
        <span className="tl-bar tl-bar--prog">
          <span className="tl-bar__fill" style={half} />
        </span>
      );
    case 'done':
      return <span className="tl-bar tl-bar--done" />;
    case 'hold':
      return (
        <span className="tl-bar tl-bar--hold">
          <span className="tl-bar__fill" style={half} />
        </span>
      );
    case 'milestone':
      return (
        <span className="tl-ms tl-ms--todo">
          <span className="tl-ms__d" />
        </span>
      );
    case 'late':
      return (
        <span className="tl-bar__late">
          <FlagGlyph />
        </span>
      );
    case 'baseline':
      return <span className="tl-baseline" />;
    case 'critical':
      return <span className="tl-bar tl-bar--todo tl-bar--critical" />;
    case 'link':
    case 'strict':
    case 'violated':
      return (
        <svg width="32" height="20" viewBox="0 0 32 20" focusable="false">
          <g className={`tl-link${kind === 'violated' ? ' tl-link--violated' : ''}`}>
            <path
              className="tl-link__line"
              d="M2 10H24"
              style={{ strokeWidth: kind === 'strict' ? 2 : 1 }}
            />
            <polygon className="tl-link__head" points="30,10 24,7 24,13" />
          </g>
        </svg>
      );
    case 'today':
      return <span className="tl-gantt__today" />;
  }
}

const NO_GROUPS: readonly LegendGroup[] = [];

export function Legend({
  id = 'tl-legend',
  inline = false,
  mode = 'status',
  groups = NO_GROUPS,
  shapes = true,
}: LegendProps) {
  const titleId = `${id}-title`;
  const rows = shapes ? ROWS : ROWS.filter((r) => r.key === 'late');
  const colours = colourItems(mode, groups);
  // useId, not `${id}-…`: the print legend and the popover are both mounted and share `id`'s default.
  const subId = useId();
  const list = (
    <>
      <ul className="tl-legend__list">
        {rows.map((item) => (
          <li key={item.key} className="tl-legend__row">
            <span className={`tl-legend__sw tl-legend__sw--${item.swatch}`} aria-hidden="true">
              <Swatch kind={item.swatch} />
            </span>
            <span className="tl-legend__label">{item.label}</span>
          </li>
        ))}
      </ul>
      <p id={subId} className="tl-legend__sub">
        {COLOUR_HEADING[mode]}
      </p>
      {colours.length > 0 ? (
        <ul className="tl-legend__list tl-legend__list--colours" aria-labelledby={subId}>
          {colours.map((c) => (
            <li key={c.key} className="tl-legend__row" data-hue={c.hue}>
              <span className="tl-legend__sw tl-legend__sw--hue" aria-hidden="true">
                <span className={c.classes.join(' ')} />
              </span>
              <span className="tl-legend__label">{c.label}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="tl-legend__note">
          {mode === 'group' ? 'This board has no groups yet.' : 'Every item uses one colour.'}
        </p>
      )}
    </>
  );
  if (inline) {
    return (
      <div className="tl-legend tl-legend--inline" role="group" aria-label="Legend">
        {list}
      </div>
    );
  }
  return (
    <div
      id={id}
      popover="auto"
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="tl-legend tl-legend--popover"
    >
      <h2 id={titleId} className="tl-legend__title">
        Legend
      </h2>
      {list}
    </div>
  );
}
