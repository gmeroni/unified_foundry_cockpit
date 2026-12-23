/**
 * The Gantt legend's rows: label (design.md §11.11) and the real Gantt classes
 * its swatch is drawn with. Kept as data apart from ui/Legend.tsx so a node
 * test can walk it against gantt.css (DESIGN rule 10: a swatch wearing a class
 * nothing defines is an invisible bug).
 *
 * THE COLOURS SECTION (RQ-0006) is `colourItems(mode, groups)`: one solid bar
 * per entry of engine `legendFor`, wearing `tl-hue--{key}` so it takes the
 * exact hue a row in that mode wears. `ALL_HUE_KEYS` lists every key any mode
 * can produce, so the test checks each one is styled, not only today's.
 */

import { legendFor } from '@/features/timelines/engine';
import type { ColourMode, HueKey, LegendGroup } from '@/features/timelines/engine';

export type LegendSwatch =
  | 'todo'
  | 'prog'
  | 'done'
  | 'hold'
  | 'milestone'
  | 'late'
  | 'baseline'
  | 'critical'
  | 'link'
  | 'violated'
  | 'today';

export interface LegendItem {
  swatch: LegendSwatch;
  label: string;
  /** Every class the swatch markup uses; each must appear in a gantt.css rule. */
  classes: readonly string[];
}

export const LEGEND_ITEMS: readonly LegendItem[] = [
  { swatch: 'todo', label: 'To start', classes: ['tl-bar', 'tl-bar--todo'] },
  {
    swatch: 'prog',
    label: 'In progress: filled to % done',
    classes: ['tl-bar', 'tl-bar--prog', 'tl-bar__fill'],
  },
  { swatch: 'done', label: 'Completed', classes: ['tl-bar', 'tl-bar--done'] },
  { swatch: 'hold', label: 'On hold', classes: ['tl-bar', 'tl-bar--hold', 'tl-bar__fill'] },
  { swatch: 'milestone', label: 'Milestone', classes: ['tl-ms', 'tl-ms--todo', 'tl-ms__d'] },
  {
    swatch: 'late',
    label: 'Late: past its end date and not completed',
    classes: ['tl-bar__late', 'tl-flag'],
  },
  { swatch: 'baseline', label: 'Baseline', classes: ['tl-baseline'] },
  {
    swatch: 'critical',
    label: 'Critical path: no slack',
    classes: ['tl-bar', 'tl-bar--todo', 'tl-bar--critical'],
  },
  { swatch: 'link', label: 'Dependency', classes: ['tl-link', 'tl-link__line', 'tl-link__head'] },
  {
    swatch: 'violated',
    label: 'Not met: the successor starts too early',
    classes: ['tl-link', 'tl-link--violated', 'tl-link__line', 'tl-link__head'],
  },
  { swatch: 'today', label: 'Today', classes: ['tl-gantt__today'] },
];

export interface ColourItem {
  key: string;
  hue: HueKey;
  label: string;
  classes: readonly string[];
}

const hueClasses = (hue: HueKey): readonly string[] => ['tl-bar', 'tl-bar--done', `tl-hue--${hue}`];

/** The legend's colour rows for a mode, in legendFor's order. */
export function colourItems(mode: ColourMode, groups: readonly LegendGroup[]): ColourItem[] {
  return legendFor(mode, groups).map((e, i) => ({
    key: `${e.key}:${i}`,
    hue: e.key,
    label: e.label,
    classes: hueClasses(e.key),
  }));
}

/** Every hue key a mode can give, for the stylesheet check. */
export const ALL_HUE_KEYS: readonly HueKey[] = [
  'status-todo',
  'status-prog',
  'status-done',
  'status-hold',
  'group-1',
  'group-2',
  'group-3',
  'group-4',
  'group-5',
  'group-6',
  'group-7',
  'group-8',
];

export const ALL_HUE_CLASSES: readonly (readonly string[])[] = ALL_HUE_KEYS.map(hueClasses);

/** The heading over the colour rows. */
export const COLOUR_HEADING: Readonly<Record<ColourMode, string>> = {
  status: 'Colour: status',
  group: 'Colour: group',
  none: 'Colour: none',
};
