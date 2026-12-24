// The home list's board summaries: one line per live board, derived on the
// server with the engine's own rules (src/features/timelines/engine/summary.ts) so the
// list and the board agree on what "overdue" and "% done" mean.
//
// TODAY IS THE WORKSPACE'S TODAY (plan D20). Overdue and due-in-14 counts are
// computed against the date in the workspace time zone (default Europe/Rome),
// so they do not flip at UTC midnight for people an hour ahead of it.
//
// QUOTATION IDS ONLY. A summary names the quotations a board is linked to by
// id; names and money are served to cockpit readers by /quotations and
// /commercial. A Timelines-only user sees that a board is linked, never to what.

import type { Queryable } from '../../db/pg.ts';
import {
  listBoards,
  readLinksByBoard,
  readLiveRowsByBoard,
  readWorkspaceRow,
} from '../../db/timelines.ts';
import type { TlBoardSummary } from '../../src/domain/timelines.ts';
import { summarizeBoard, todayIso } from '../../src/features/timelines/engine/index.ts';

export async function listBoardSummaries(
  db: Queryable,
  now: Date = new Date(),
): Promise<TlBoardSummary[]> {
  const [boards, rowsByBoard, linksByBoard, ws] = await Promise.all([
    listBoards(db),
    readLiveRowsByBoard(db),
    readLinksByBoard(db),
    readWorkspaceRow(db),
  ]);
  const today = todayIso(ws.timezone, now);
  return boards.map((board) => {
    const s = summarizeBoard(rowsByBoard.get(board.id) ?? [], today, board.workingDays);
    return {
      id: board.id,
      name: board.name,
      functionalContactId: board.functionalContactId,
      backendContactId: board.backendContactId,
      frontendContactId: board.frontendContactId,
      position: board.position,
      start: s.start,
      end: s.end,
      pct: Math.round(s.pct),
      status: s.status,
      leafCount: s.leafCount,
      doneCount: s.doneCount,
      overdueCount: s.overdueCount,
      dueIn14Count: s.dueIn14Count,
      effortTenths: s.effortTenths,
      missingEffortCount: s.missingEffortCount,
      archived: board.archivedAt !== null,
      quotationIds: linksByBoard.get(board.id) ?? [],
      rev: board.rev,
    };
  });
}
