// `/api/timelines/boards/:boardId/export?format=csv|json|xlsx` -- a board as a file.
//
//   GET  an attachment: the Excel-ready CSV (default) or the versioned board
//        JSON, or the workbook with a weekly Gantt grid (exportXlsx.ts), named
//        from the board in plain ASCII                                 timelines read
//
// The formats and their guards (BOM, formula defusing, people limited to the
// ones the board names) are server/timelines/export.ts. `today` for derived
// container status is the workspace's today (plan D20).

import type { NextRequest } from 'next/server';
import { readBoardForExport } from '../../../../../../db/timelines.ts';
import { todayIso } from '@/features/timelines/engine';
import { apiAccess, openStore } from '../../../../../../server/auth/guard.ts';
import { boardXlsx } from '../../../../../../server/timelines/exportXlsx.ts';
import { XLSX_MIME } from '../../../../../../server/timelines/xlsx.ts';
import { boardCsv, boardJson, exportFilename } from '../../../../../../server/timelines/export.ts';
import {
  NOT_FOUND_BOARD,
  internalError,
  isPathId,
  json,
  timelinesGate,
} from '../../../../../../server/timelines/http.ts';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ boardId: string }> },
): Promise<Response> {
  const access = await apiAccess(request, 'GET /api/timelines/boards/:boardId/export');
  const gate = await timelinesGate(access, 'read');
  if (!gate.ok) return gate.response;
  const { boardId } = await context.params;
  if (!isPathId(boardId)) return NOT_FOUND_BOARD();
  const format = new URL(request.url).searchParams.get('format') ?? 'csv';
  if (format !== 'csv' && format !== 'json' && format !== 'xlsx') {
    return json(400, { error: '`format` must be csv, json or xlsx.' });
  }
  try {
    const data = await readBoardForExport((await openStore()).db, boardId);
    if (data === null) return NOT_FOUND_BOARD();
    const now = new Date();
    const today = todayIso(data.settings.timezone, now);
    const filename = exportFilename(data.payload.board.name, format, today);
    const headers = {
      'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Content-Type-Options': 'nosniff',
    };
    if (format === 'csv') {
      return new Response(boardCsv(data, today), {
        status: 200,
        headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' },
      });
    }
    if (format === 'xlsx') {
      return new Response(new Uint8Array(boardXlsx(data, today)), {
        status: 200,
        headers: { ...headers, 'Content-Type': XLSX_MIME },
      });
    }
    return new Response(JSON.stringify(boardJson(data, now.toISOString()), null, 2), {
      status: 200,
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' },
    });
  } catch (error) {
    return internalError('GET board export', error);
  }
}
