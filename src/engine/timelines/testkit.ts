// Fixtures shared by the Timelines engine tests. Test-only: index.ts does not
// export it. Names are invented.

import type { TlDependency, TlPerson, TlRow } from '@/domain/timelines';
import { addWork, fromDay, toDay } from './calendar';

/** 2026-03-02 is a Monday; wd(0) is that day, wd(5) the Monday after. */
export const BASE = '2026-03-02';

/** The i-th working day (Monday to Friday) from BASE, as an ISO date. */
export function wd(i: number): string {
  return fromDay(addWork(toDay(BASE), i));
}

let counter = 0;

export function row(over: Partial<TlRow> & { id: string }): TlRow {
  counter += 1;
  return {
    boardId: 'b1',
    parentId: null,
    level: 1,
    position: counter * 1000,
    num: counter,
    name: over.id,
    color: null,
    ownerId: null,
    coOwnerId: null,
    status: 'not-started',
    statusOverride: null,
    start: null,
    end: null,
    pct: 0,
    effortTenths: null,
    milestone: false,
    tags: [],
    adoId: null,
    adoSnapshot: null,
    legacyId: null,
    updatedRev: 1,
    deletedAt: null,
    ...over,
  };
}

/** A leaf under `parentId` dated by working-day indices. */
export function leaf(
  id: string,
  parentId: string | null,
  s: number | null,
  e: number | null,
  over: Partial<TlRow> = {},
): TlRow {
  return row({
    id,
    parentId,
    level: parentId === null ? 1 : 2,
    start: s === null ? null : wd(s),
    end: e === null ? null : wd(e),
    ...over,
  });
}

export function dep(
  predId: string,
  succId: string,
  type: TlDependency['type'] = 'FS',
  lagDays = 0,
  strictness: TlDependency['strictness'] = null,
): TlDependency {
  return {
    id: `${predId}>${succId}`,
    boardId: 'b1',
    predId,
    succId,
    type,
    lagDays,
    strictness,
    updatedRev: 1,
  };
}

export function person(id: string, name: string): TlPerson {
  return {
    id,
    name,
    fullName: null,
    areaId: null,
    role: null,
    kind: 'member',
    color: null,
    active: true,
  };
}
