// Board exports: the CSV people open in Excel, and the versioned JSON that
// round-trips a board. Read by app/api/timelines/boards/[boardId]/export.
//
// CSV FOR A EUROPEAN EXCEL. Semicolon-separated, UTF-8 with a byte-order mark
// (without it Excel reads the file as the local code page and mangles every
// accent), CRLF line ends, dates as dd/mm/yyyy and a decimal COMMA in effort.
// That is what a double-click opens correctly in the workspace's default
// locale (Europe/Rome). Cells holding `;`, `"` or a line break are quoted.
//
// SPRINT AND ITERATION PATH ARE DERIVED, as on the board (RQ-0005): the sprint
// the row starts in, else ends in (src/features/timelines/engine/sprint.ts), and the
// path from the workspace pattern, blank while none is set. The JSON carries
// neither, because a derived value is not part of what round-trips. This CSV
// is not an Azure DevOps import file (no Work Item Type, no Title hierarchy).
//
// CONTAINERS SHOW WHAT THE BOARD SHOWS. A group's dates, %, effort and status
// are derived from its leaves with the engine's rules (deriveAll), not the
// stored values the board ignores; status is the label people see, never the
// stored key.
//
// FORMULA INJECTION IS DEFUSED. A cell that begins with = + - @, a tab or a CR
// is a formula to a spreadsheet, and a row name is free text anyone with write
// access typed. Such a cell gets a leading apostrophe, the OWASP remedy:
// Excel shows the text and runs nothing.
//
// THE JSON NAMES ONLY THE PEOPLE THE BOARD USES (and their areas), never the
// whole people list, and carries `format` and `version` so a later importer
// can refuse what it does not understand. Version 2 (RQ-0018, migration 0017):
// the board carries the three key contacts (`functionalContactId`,
// `backendContactId`, `frontendContactId`) and no `leadId`; the people list
// names the key contacts instead of the lead.

import type { TlBoardExportData } from '../../db/timelines.ts';
import {
  TL_STATUS_LABEL,
  type IsoDate,
  type IsoInstant,
  type TlDependency,
} from '../../src/domain/timelines.ts';
import {
  buildTree,
  deriveAll,
  iterationPath,
  rowSprintDate,
  sprintLabel,
} from '../../src/features/timelines/engine/index.ts';

export const CSV_HEADER = [
  'ID',
  'Level',
  'Name',
  'Owner',
  'Co-owner',
  'Status',
  'Start',
  'End',
  'Duration',
  '% done',
  'Effort MD',
  'Predecessors',
  'Tags',
  'ADO',
  'Sprint',
  'Iteration Path',
] as const;

// Exported for the roster export (server/team/rosterCsv.ts), which shares this format.
export const BOM = '\uFEFF';
export const CRLF = '\r\n';

/** A cell a spreadsheet would run as a formula gets a leading apostrophe. */
export function defuse(cell: string): string {
  return /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
}

/** Defused, then quoted when it holds the separator, a quote or a line break. */
export function csvCell(value: string | number | null): string {
  const text = defuse(value === null ? '' : String(value));
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** 'YYYY-MM-DD' -> 'dd/mm/yyyy'; blank for none. */
export function dmy(iso: IsoDate | null): string {
  if (iso === null) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const tenthsToMd = (t: number | null): string =>
  t === null ? '' : (t / 10).toString().replace('.', ',');

export function predecessorText(
  deps: readonly TlDependency[],
  numOf: ReadonlyMap<string, number>,
): string {
  return deps
    .map((d) => ({ d, num: numOf.get(d.predId) }))
    .filter((x): x is { d: TlDependency; num: number } => x.num !== undefined)
    .sort((a, b) => a.num - b.num)
    .map(({ d, num }) => {
      const lag = d.lagDays === 0 ? '' : d.lagDays > 0 ? `+${d.lagDays}` : String(d.lagDays);
      return `#${num} ${d.type}${lag}`;
    })
    .join('; ');
}

/** The whole CSV file, BOM included. `today` decides nothing visible but is the engine's input. */
export function boardCsv(data: TlBoardExportData, today: IsoDate): string {
  const { payload, people, settings } = data;
  const tree = buildTree(payload.rows);
  const derived = deriveAll(tree, today, payload.board.workingDays);
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const numOf = new Map(payload.rows.map((r) => [r.id, r.num]));
  const predsOf = new Map<string, TlDependency[]>();
  for (const dep of payload.deps) {
    const list = predsOf.get(dep.succId) ?? [];
    list.push(dep);
    predsOf.set(dep.succId, list);
  }
  const lines = [CSV_HEADER.map(csvCell).join(';')];
  for (const row of tree.order) {
    const d = derived.get(row.id);
    const person = (id: string | null) => (id === null ? '' : (nameOf.get(id) ?? ''));
    const sprintAt = rowSprintDate({ start: d?.start ?? row.start, end: d?.end ?? row.end });
    lines.push(
      [
        `#${row.num}`,
        row.level,
        row.name,
        person(row.ownerId),
        person(row.coOwnerId),
        TL_STATUS_LABEL[d?.status ?? row.status],
        dmy(d?.start ?? row.start),
        dmy(d?.end ?? row.end),
        d?.durationDays ?? '',
        Math.round(d?.pct ?? row.pct),
        tenthsToMd(d?.effortTenths ?? row.effortTenths),
        predecessorText(predsOf.get(row.id) ?? [], numOf),
        row.tags.join('; '),
        row.adoId,
        sprintLabel(sprintAt),
        iterationPath(sprintAt, settings.adoIterationPattern),
      ]
        .map((v) => csvCell(v))
        .join(';'),
    );
  }
  return BOM + lines.join(CRLF) + CRLF;
}

export const BOARD_EXPORT_FORMAT = 'timelines-board';
export const BOARD_EXPORT_VERSION = 2;

/** The board payload plus the people and areas it names, versioned. */
export function boardJson(data: TlBoardExportData, exportedAt: IsoInstant) {
  const { payload } = data;
  return {
    format: BOARD_EXPORT_FORMAT,
    version: BOARD_EXPORT_VERSION,
    exportedAt,
    board: payload.board,
    rows: payload.rows,
    deps: payload.deps,
    baselines: payload.baselines,
    links: payload.links,
    people: data.people,
    areas: data.areas,
  };
}

/**
 * `timelines-<board>-<date>.<ext>` in plain ASCII: accents folded, anything
 * else that is not a letter, digit, dot or dash becomes a dash, so the name
 * is safe inside a Content-Disposition header with no encoding.
 */
export function exportFilename(
  boardName: string,
  ext: 'csv' | 'json' | 'xlsx',
  date: IsoDate,
): string {
  const slug = boardName
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80)
    .replace(/[-.]+$/g, '');
  return `timelines-${slug === '' ? 'board' : slug}-${date}.${ext}`;
}
