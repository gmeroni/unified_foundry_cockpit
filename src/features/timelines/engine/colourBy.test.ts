// colourBy.ts: every status maps to a token, late is not an input, Group mode
// is exactly the colorIndex the Gantt always used, and the legend's order is
// stable.

import { describe, expect, it } from 'vitest';
import { TL_STATUSES } from '@/domain/timelines';
import {
  COLOUR_MODES,
  NEUTRAL_HUE,
  STATUS_HUE,
  colorIndex,
  hueFor,
  isColourMode,
  legendFor,
} from './colourBy';

const GROUPS = [
  { name: 'Discovery', color: 'tl-group-3' },
  { name: 'Build', color: null },
  { name: 'Launch', color: 'tl-group-3' },
  { name: 'Run', color: 'tl-group-7' },
];

describe('hueFor', () => {
  it('maps every status to its own --tl-status-* token in Status mode', () => {
    const tokens = TL_STATUSES.map((s) => hueFor(s, 'tl-group-2', 'status').token);
    expect(tokens).toEqual([
      '--tl-status-todo',
      '--tl-status-prog',
      '--tl-status-done',
      '--tl-status-hold',
    ]);
    expect(new Set(tokens).size).toBe(4);
    for (const s of TL_STATUSES) expect(hueFor(s, null, 'status')).toBe(STATUS_HUE[s]);
  });

  it('ignores the group colour in Status mode', () => {
    expect(hueFor('done', 'tl-group-1', 'status')).toEqual(hueFor('done', null, 'status'));
  });

  it('has no late input: a late row wears its status hue (late stays a flag and a word)', () => {
    // The signature itself is the guarantee; pin its arity so a "late" argument
    // cannot slip in unnoticed.
    expect(hueFor.length).toBe(3);
    expect(hueFor('in-progress', null, 'status').key).toBe('status-prog');
  });

  it('matches colorIndex in Group mode, slate for a group with no colour', () => {
    for (const c of ['tl-group-1', 'tl-group-5', '7', 'group-4', '', null, undefined, 'red']) {
      expect(hueFor('done', c, 'group')).toEqual({
        key: `group-${colorIndex(c)}`,
        token: `--tl-group-${colorIndex(c)}`,
      });
    }
    expect(hueFor('done', null, 'group')).toEqual(NEUTRAL_HUE);
  });

  it('is slate for every row in None mode', () => {
    for (const s of TL_STATUSES) {
      expect(hueFor(s, 'tl-group-2', 'none')).toEqual({ key: 'group-8', token: '--tl-group-8' });
    }
  });
});

describe('legendFor', () => {
  it('lists the four statuses in workflow order', () => {
    expect(legendFor('status', GROUPS).map((e) => [e.label, e.key])).toEqual([
      ['To start', 'status-todo'],
      ['In progress', 'status-prog'],
      ['Completed', 'status-done'],
      ['On hold', 'status-hold'],
    ]);
  });

  it('lists every group in board order, by name, with its hue', () => {
    expect(legendFor('group', GROUPS).map((e) => [e.label, e.token])).toEqual([
      ['Discovery', '--tl-group-3'],
      ['Build', '--tl-group-8'],
      ['Launch', '--tl-group-3'],
      ['Run', '--tl-group-7'],
    ]);
  });

  it('is empty for None', () => {
    expect(legendFor('none', GROUPS)).toEqual([]);
  });

  it('is stable: the same input gives the same order', () => {
    for (const m of COLOUR_MODES) expect(legendFor(m, GROUPS)).toEqual(legendFor(m, GROUPS));
  });
});

describe('isColourMode', () => {
  it('accepts the three modes and nothing else', () => {
    for (const m of COLOUR_MODES) expect(isColourMode(m)).toBe(true);
    for (const v of ['owner', 'Status', '', null, 3, undefined])
      expect(isColourMode(v)).toBe(false);
  });
});
