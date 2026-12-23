// The board frame's pure rules: names, filter counts, where New item goes, the
// load-failure sentences, shift requests and the working-week mask.

import { describe, expect, it } from 'vitest';
import { buildTree } from '@/features/timelines/engine';
import { leaf, row } from '@/features/timelines/engine/testkit';
import type { TimelinesFailureCode } from '@/features/timelines/state';
import {
  daysFromMask,
  filterFacetCount,
  loadFailureCopy,
  maskFromDays,
  mdFromTenths,
  newItemTarget,
  shiftMessage,
  shiftRequest,
  tenthsFromMd,
  uniqueBoardName,
} from './boardLogic';

describe('uniqueBoardName', () => {
  it('keeps a free name and numbers a taken one', () => {
    expect(uniqueBoardName('Quay Wall', ['Harbour Intake'])).toBe('Quay Wall');
    expect(uniqueBoardName('Quay Wall', ['quay wall'])).toBe('Quay Wall (2)');
    expect(uniqueBoardName('Quay Wall', ['Quay Wall', 'Quay Wall (2)'])).toBe('Quay Wall (3)');
  });
});

describe('filterFacetCount', () => {
  it('counts each separate filter once', () => {
    expect(filterFacetCount({})).toBe(0);
    expect(filterFacetCount({ text: ' ' })).toBe(0);
    expect(
      filterFacetCount({
        text: 'quay',
        owners: ['a', 'b'],
        statuses: ['late'],
        columns: { tags: ['x'], ado: [] },
      }),
    ).toBe(3 + 1);
  });
});

describe('newItemTarget', () => {
  const tree = buildTree([
    row({ id: 'g1', level: 1 }),
    leaf('a', 'g1', 0, 2),
    row({ id: 'g2', level: 1 }),
    leaf('b', 'g2', 0, 2),
  ]);
  it('goes to the focused row\u2019s group', () => {
    expect(newItemTarget(tree, 'a')).toEqual({ parentId: 'g1', level: 2 });
    expect(newItemTarget(tree, 'g1')).toEqual({ parentId: 'g1', level: 2 });
  });
  it('falls back to the last group', () => {
    expect(newItemTarget(tree, null)).toEqual({ parentId: 'g2', level: 2 });
  });
  it('adds the first group on an empty board', () => {
    expect(newItemTarget(buildTree([]), null)).toEqual({ parentId: null, level: 1 });
  });
});

describe('loadFailureCopy', () => {
  const copy = (code: TimelinesFailureCode) => loadFailureCopy({ code, status: null, message: '' });
  it('gives every code a sentence and the right action', () => {
    expect(copy('network').action).toBe('retry');
    expect(copy('network').message).toContain('connection dropped');
    expect(copy('server').message).toContain('server reported an error');
    expect(copy('unavailable').message).toContain('briefly unavailable');
    expect(copy('unauthenticated').action).toBe('sign-in');
    expect(copy('forbidden').action).toBe('back');
    expect(copy('not-found').message).toContain('deleted more than 30 days ago');
    expect(loadFailureCopy(null).action).toBe('retry');
  });
});

describe('shift requests', () => {
  it('signs the amount and refuses out-of-range values', () => {
    expect(shiftRequest(3, 'later')).toBe(3);
    expect(shiftRequest(3, 'earlier')).toBe(-3);
    expect(shiftRequest(0, 'later')).toBeNull();
    expect(shiftRequest(366, 'later')).toBeNull();
    expect(shiftRequest(1.5, 'later')).toBeNull();
  });
  it('words the toast', () => {
    expect(shiftMessage(3, -2)).toBe('Shifted 3 rows by 2 working days.');
    expect(shiftMessage(1, 1)).toBe('Shifted 1 row by 1 working day.');
  });
});

describe('working week and effort figures', () => {
  it('round-trips Monday to Friday as 31', () => {
    expect(maskFromDays([true, true, true, true, true, false, false])).toBe(31);
    expect(daysFromMask(31)).toEqual([true, true, true, true, true, false, false]);
  });
  it('reads MD figures as tenths', () => {
    expect(tenthsFromMd('12,5')).toBe(125);
    expect(tenthsFromMd('')).toBeNull();
    expect(Number.isNaN(tenthsFromMd('abc'))).toBe(true);
    expect(mdFromTenths(125)).toBe('12.5');
    expect(mdFromTenths(null)).toBe('');
  });
});
