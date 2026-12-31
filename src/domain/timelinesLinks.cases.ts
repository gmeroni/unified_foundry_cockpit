// One table of dependency-link cases, run against BOTH paths that decide a
// link: the client's canDepend (src/features/timelines/engine/deps.test.ts)
// and the server's applier, against a real PGlite store
// (db/timelinesOps.test.ts). If the two ever disagree, one of those suites
// fails on the same row of this table. Names are invented.
//
// The board:
//   group-g1            group-g2
//     item-aaa            item-xxx   (waits on group-g1)
//       subitem-a1        item-yyy   (waits on item-bbb)
//     item-bbb
//   item-del under group-g2, deleted
//
// PORTABLE UNDER BARE NODE: db/ imports it (relative `.ts` imports only).

import type { LinkRefusal } from './timelinesLinks.ts';

export interface LinkCaseRow {
  id: string;
  parentId: string | null;
  level: 1 | 2 | 3;
  deleted?: true;
}

export const LINK_CASE_ROWS: readonly LinkCaseRow[] = [
  { id: 'group-g1', parentId: null, level: 1 },
  { id: 'item-aaa', parentId: 'group-g1', level: 2 },
  { id: 'subitem-a1', parentId: 'item-aaa', level: 3 },
  { id: 'item-bbb', parentId: 'group-g1', level: 2 },
  { id: 'group-g2', parentId: null, level: 1 },
  { id: 'item-xxx', parentId: 'group-g2', level: 2 },
  { id: 'item-yyy', parentId: 'group-g2', level: 2 },
  { id: 'item-del', parentId: 'group-g2', level: 2, deleted: true },
];

export const LINK_CASE_DEPS: readonly { id: string; predId: string; succId: string }[] = [
  { id: 'dep-base-01', predId: 'group-g1', succId: 'item-xxx' },
  { id: 'dep-base-02', predId: 'item-bbb', succId: 'item-yyy' },
];

export interface LinkCase {
  name: string;
  predId: string;
  succId: string;
  /** null: the link is made. */
  expect: LinkRefusal | null;
}

export const LINK_CASES: readonly LinkCase[] = [
  { name: 'an ordinary link', predId: 'item-aaa', succId: 'item-bbb', expect: null },
  { name: 'a leaf to a group elsewhere', predId: 'item-bbb', succId: 'group-g2', expect: null },
  { name: 'a link that only looks circular', predId: 'item-yyy', succId: 'item-aaa', expect: null },
  { name: 'a row on itself', predId: 'item-aaa', succId: 'item-aaa', expect: 'self' },
  { name: 'a row that never existed', predId: 'item-aaa', succId: 'row-missing', expect: 'gone' },
  { name: 'a deleted row', predId: 'item-aaa', succId: 'item-del', expect: 'gone' },
  {
    name: 'a group on its own sub-item',
    predId: 'group-g1',
    succId: 'subitem-a1',
    expect: 'family',
  },
  {
    name: 'a sub-item on its own item',
    predId: 'subitem-a1',
    succId: 'item-aaa',
    expect: 'family',
  },
  { name: 'the same pair again', predId: 'group-g1', succId: 'item-xxx', expect: 'duplicate' },
  { name: 'a plain two-link loop', predId: 'item-yyy', succId: 'item-bbb', expect: 'loop' },
  // The two the client used to offer and the server refused:
  {
    name: 'a loop through a group: g1 waits for its child a1, which waits on xxx',
    predId: 'item-xxx',
    succId: 'subitem-a1',
    expect: 'loop',
  },
  {
    name: 'a loop into a group: g1 cannot start before yyy, whose chain starts inside g1',
    predId: 'item-yyy',
    succId: 'group-g1',
    expect: 'loop',
  },
];
