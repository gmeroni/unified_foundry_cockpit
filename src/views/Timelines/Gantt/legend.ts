/**
 * The Gantt legend's rows: label (design.md §11.11) and the real Gantt classes
 * its swatch is drawn with. Kept as data apart from ui/Legend.tsx so a node
 * test can walk it against gantt.css (DESIGN rule 10: a swatch wearing a class
 * nothing defines is an invisible bug).
 */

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
