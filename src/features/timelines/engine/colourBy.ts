// Which hue a board row wears (RQ-0006): plain data in, a hue key and a CSS
// token name out. Pure, no DOM and no React, so the Gantt pane, the table's
// status icon, the legend and an exporter (RQ-0013's PDF) all read the same
// answer from one place.
//
// THREE MODES, ONE PALETTE. `status` (the default) gives each status a hue;
// `group` is the colour the board always had, the level-1 group's own token
// (slate when it has none); `none` is slate for every row. Status mode adds no
// colour value of its own: its four tokens alias group tokens in tokens.css, so
// the 3:1 check those already pass carries over (e2e/contrast.spec.ts measures
// it again on the rendered app).
//
// SHAPE AND WORD STILL CARRY STATUS. The hue is a second, faster signal: the
// Gantt bar keeps its outline / track / solid / hatch, the table keeps the
// word. Colour is never the only way to read a status.
//
// LATE IS NOT A HUE. Red belongs to late, which stays a flag, the end date in
// deficit ink and the word "Late". Neither input here knows about late, so a
// late row wears the same hue as an on-time row with its status. No status hue
// is red, rose, indigo or amber.
//
// A CONTAINER'S STATUS IS ITS DERIVED ONE (derive.ts: the override, else the
// auto roll-up), the same value the table's Status column shows. The caller
// passes it; this module never derives.

import type { TlStatus } from '@/domain/timelines';
import { TL_STATUS_LABEL, TL_STATUSES } from '@/domain/timelines';
import type { TlTree } from './tree';

export type ColourMode = 'status' | 'group' | 'none';

export const COLOUR_MODES: readonly ColourMode[] = ['status', 'group', 'none'];

export const COLOUR_MODE_LABEL: Readonly<Record<ColourMode, string>> = {
  status: 'Status',
  group: 'Group',
  none: 'None',
};

export type StatusHueKey = 'status-todo' | 'status-prog' | 'status-done' | 'status-hold';
export type GroupHueKey = `group-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`;
export type HueKey = StatusHueKey | GroupHueKey;

export interface Hue {
  /** Stable key: the Gantt row's `data-hue`, the legend's `tl-hue--{key}` class. */
  key: HueKey;
  /** The CSS custom property that holds the colour, e.g. '--tl-status-done'. */
  token: string;
}

/** Each status's hue. Slate, blue, green, olive: aliases of --tl-group-8/1/5/7. */
export const STATUS_HUE: Readonly<Record<TlStatus, Hue & { key: StatusHueKey }>> = {
  'not-started': { key: 'status-todo', token: '--tl-status-todo' },
  'in-progress': { key: 'status-prog', token: '--tl-status-prog' },
  done: { key: 'status-done', token: '--tl-status-done' },
  'on-hold': { key: 'status-hold', token: '--tl-status-hold' },
};

/** A group colour token name ('tl-group-3', or a bare '3') to 1–8; slate (8) otherwise. */
export function colorIndex(color: string | null | undefined): number {
  if (!color) return 8;
  const m = /(?:^|group-?)([1-8])$/.exec(color.trim());
  return m ? Number(m[1]) : 8;
}

function groupHue(n: number): Hue {
  return { key: `group-${n}` as GroupHueKey, token: `--tl-group-${n}` };
}

/** Slate: None mode, and Group mode for a group with no colour. */
export const NEUTRAL_HUE: Hue = groupHue(8);

/**
 * The hue a row wears. `status` is the row's derived status; `groupColor` is
 * its level-1 group's stored colour (null or undefined when it has none).
 */
export function hueFor(
  status: TlStatus,
  groupColor: string | null | undefined,
  mode: ColourMode,
): Hue {
  switch (mode) {
    case 'status':
      return STATUS_HUE[status];
    case 'group':
      return groupHue(colorIndex(groupColor));
    case 'none':
      return NEUTRAL_HUE;
  }
}

export interface LegendHue extends Hue {
  label: string;
}

/** A level-1 group as the legend needs it. */
export interface LegendGroup {
  name: string;
  color: string | null;
}

/** The board's level-1 groups (the tree's roots), in board order. */
export function legendGroups(tree: Pick<TlTree, 'children'>): LegendGroup[] {
  return (tree.children.get(null) ?? []).map((r) => ({ name: r.name, color: r.color }));
}

/**
 * The legend's colour entries for a mode, in a stable order: the four statuses
 * in workflow order; the groups in board order (one entry each, so two groups
 * that share a hue both appear by name); nothing for None.
 */
export function legendFor(mode: ColourMode, groups: readonly LegendGroup[]): LegendHue[] {
  switch (mode) {
    case 'status':
      return TL_STATUSES.map((s) => ({ ...STATUS_HUE[s], label: TL_STATUS_LABEL[s] }));
    case 'group':
      return groups.map((g) => ({ ...groupHue(colorIndex(g.color)), label: g.name }));
    case 'none':
      return [];
  }
}

export function isColourMode(v: unknown): v is ColourMode {
  return typeof v === 'string' && (COLOUR_MODES as readonly string[]).includes(v);
}
