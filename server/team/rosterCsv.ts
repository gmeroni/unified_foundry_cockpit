// The Weekly roster as a CSV (RQ-0012): one row per person on a quarter's
// roster, `Name;Email;Role`, nothing else. Read by
// app/api/team/roster/export/route.ts.
//
// THE BOARD EXPORT'S FORMAT, AND ITS CELL RULES. Semicolons, UTF-8 with a BOM,
// CRLF, and every cell through `csvCell` (server/timelines/export.ts): quoted
// when it holds `;`, `"` or a line break, and defused with a leading apostrophe
// when it begins with = + - @, a tab or a CR. So a double-click opens it in the
// workspace's European Excel with accents intact, and a name someone typed as a
// formula runs nothing.
//
// NO MONEY COLUMN, ON PURPOSE. No rate, FTE, premium-flex flag or cost: the
// file is a contact list, and a cell of the rate card in a file that leaves the
// app would be the leak PRODUCT.md's "no figure from the rate card" rule exists
// to prevent.
//
// THE EMAIL COLUMN IS ALWAYS THERE. A caller without Planning settings Edit gets
// it blank (`emails` null) rather than a two-column file, so a spreadsheet
// built on the export does not shift when someone with the grant downloads it.

import { BOM, CRLF, csvCell } from '../timelines/export.ts';

export const ROSTER_CSV_HEADER = ['Name', 'Email', 'Role'] as const;

export interface RosterCsvRow {
  id: string;
  name: string;
  role: string;
}

/** Rows in the order given; `emails` by person id, or null when none may be read. */
export function rosterCsv(
  rows: ReadonlyArray<RosterCsvRow>,
  emails: Readonly<Record<string, string>> | null,
): string {
  const lines = [ROSTER_CSV_HEADER.join(';')];
  for (const row of rows) {
    lines.push([csvCell(row.name), csvCell(emails?.[row.id] ?? null), csvCell(row.role)].join(';'));
  }
  return BOM + lines.join(CRLF) + CRLF;
}

/** `team-roster-<quarter>-<yyyy-mm-dd>.csv`, ASCII only, safe in a header. */
export function rosterFilename(quarterKey: string, today: string): string {
  const slug = quarterKey
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return `team-roster-${slug === '' ? 'quarter' : slug}-${today}.csv`;
}
