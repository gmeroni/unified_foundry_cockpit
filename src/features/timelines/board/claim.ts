// The board header's claim sentence (design.md §11.2), computed from the tree and
// the derived values: "Ends 30 Apr 2027 with 13 items late · 46% done". Same
// sentence logic as the cockpit's `timelineHead`, over leaves only.
//
// A CLAIM, NOT A LABEL. It leads with the end date and what is wrong with it; a
// board with nothing late says it is on schedule; a finished one says so. The tail
// carries the plain average of leaf % so the header answers "how far" without a
// click. "Who" is the UF Key Contacts, shown beside the claim (BoardHeader), not
// in it: three names do not fit a sentence (RQ-0018 retired the single Lead).

import type { IsoDate } from '@/domain/timelines';
import { formatDate } from '@/features/timelines/engine';
import type { DateFormat, TlDerived, TlTree } from '@/features/timelines/engine';
import { plural } from '../ui/toastModel';

export interface ClaimInput {
  tree: TlTree;
  derived: ReadonlyMap<string, TlDerived>;
  today: IsoDate;
  dateFormat: DateFormat;
}

export interface ClaimFacts {
  end: IsoDate | null;
  late: number;
  leaves: number;
  done: number;
  pct: number;
}

export function claimFacts(tree: TlTree, derived: ReadonlyMap<string, TlDerived>): ClaimFacts {
  let end: IsoDate | null = null;
  let late = 0;
  let leaves = 0;
  let done = 0;
  let sum = 0;
  for (const row of tree.order) {
    if (!tree.isLeaf(row.id)) continue;
    const d = derived.get(row.id);
    if (!d) continue;
    leaves += 1;
    sum += d.pct;
    if (d.status === 'done') done += 1;
    if (d.late) late += 1;
    if (d.end !== null && (end === null || d.end > end)) end = d.end;
  }
  return { end, late, leaves, done, pct: leaves === 0 ? 0 : Math.round(sum / leaves) };
}

export function boardClaim(input: ClaimInput): string {
  const f = claimFacts(input.tree, input.derived);
  const date = f.end === null ? '' : formatDate(f.end, input.dateFormat);
  let head: string;
  if (f.leaves > 0 && f.done === f.leaves) head = `All ${f.leaves} items completed`;
  else if (f.end === null) head = 'No item has dates yet';
  else {
    const verb = f.end < input.today ? 'Ended' : 'Ends';
    head =
      f.late > 0
        ? `${verb} ${date} with ${plural(f.late, 'item')} late`
        : `${verb} ${date} and is on schedule`;
  }
  const tail: string[] = [];
  if (f.leaves > 0) tail.push(`${f.pct}% done`);
  return [head, ...tail].join(' \u00b7 ');
}
