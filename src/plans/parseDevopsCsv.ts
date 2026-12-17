// The DevOps work-item query export, parsed into `DevopsExport`
// (src/domain/plan.ts is the contract; this file is the only reader of the CSV).
//
// THE SHAPE OF THE REAL FILE, and each point is handled because it was seen:
//   * a UTF-8 BOM before the first header, CRLF line ends;
//   * `;` as the delimiter (a European Excel/DevOps locale); a `,` export
//     exists too, so the delimiter is read from the header line;
//   * "Tags" appears as SEVERAL columns -- DevOps writes one column per tag
//     slot -- and a cell may itself hold `;`-joined tags, and may be quoted with
//     `""` escapes and a stray trailing quote (`" Supply Chain"""`). Every column
//     headed Tags is a tag cell; each is split, trimmed, stripped of quotes,
//     de-duplicated (exact text, first position kept).
//
// COLUMNS ARE FOUND BY HEADER NAME (trimmed, case-insensitive), never by
// position: a query's column order is the author's choice.
//   required  ID, Work Item Type, Title, State
//   optional  Effort, Parent, Closed Date, Activated Date
// ASSIGNED TO IS NEVER READ INTO THE OUTPUT. It holds client staff names and
// emails; nothing downstream needs them, and a payload is stored and logged.
//
// REFUSALS name a column, never a cell. A file with none of ID / Work Item Type /
// State in its header is `not-a-devops-extract`; a header with some of them but
// lacking a required one is `missing-column` naming the first absent.
//
// DATES. ISO (`YYYY-MM-DD`, optional time) is taken as is. `a/b/yyyy[ time]
// [ AM|PM]` is ambiguous, so it is resolved PER COLUMN, from the evidence of the
// whole column: any `a` > 12 means D/M; else any `b` > 12 means M/D; with no
// evidence either way it is M/D, because the DevOps web UI and its CSV export
// default to the US order for the tenant's en-US display language, and that is
// the order the Closed Date column of the real file was observed to use. A
// column mixing both proofs is read D/M and its M/D rows come out null rather
// than silently wrong. The time of day is dropped: every consumer buckets by
// day or week. Anything unparseable, or not a real calendar date, is null.
//
// EFFORT: '' and non-numeric are null; `,` and `.` are both decimal marks. A
// thousands-grouped value ("1.234,5") is non-numeric and so null -- an Effort of
// that size is an Epic's euro figure, which no consumer counts anyway.
//
// Pure: text in, value out.

import type { DevopsExport, DevopsItem, IsoDate } from '@/domain/plan';
import { PlanImportError } from './errors';

/** Split RFC-4180 text into rows of fields. Blank lines are dropped. */
function parseRows(text: string, delim: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStart = true;

  const endRow = () => {
    row.push(field);
    field = '';
    fieldStart = true;
    if (!(row.length === 1 && row[0].trim() === '')) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"' && fieldStart) {
      inQuotes = true;
      fieldStart = false;
    } else if (c === delim) {
      row.push(field);
      field = '';
      fieldStart = true;
    } else if (c === '\n') {
      endRow();
    } else if (c === '\r') {
      if (text[i + 1] !== '\n') endRow();
    } else {
      field += c;
      fieldStart = false;
    }
  }
  if (field !== '' || row.length > 0) endRow();
  return rows;
}

function parseEffort(raw: string): number | null {
  const t = raw.trim().replace(',', '.');
  // Unsigned only: a negative effort would SUBTRACT from a backlog, and no
  // estimate is below zero. It reads as unsized, like any other non-number.
  if (t === '' || !/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

function splitTags(cells: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const cell of cells) {
    for (const part of cell.split(';')) {
      const tag = part.replace(/"/g, '').trim();
      if (tag === '' || seen.has(tag)) continue;
      seen.add(tag);
      out.push(tag);
    }
  }
  return out;
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/;
const SLASH_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+.*)?$/;

function validIso(y: number, m: number, d: number): IsoDate | null {
  const ms = Date.UTC(y, m - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** One whole column of raw date text -> ISO dates, the D/M vs M/D order decided once. */
function resolveDateColumn(values: string[]): (IsoDate | null)[] {
  // Proof of D/M wins; proof of M/D and no proof at all both leave the default.
  const dayFirst = values.some((v) => {
    const m = SLASH_RE.exec(v.trim());
    return m !== null && Number(m[1]) > 12;
  });
  return values.map((v) => {
    const t = v.trim();
    if (t === '') return null;
    const iso = ISO_RE.exec(t);
    if (iso) return validIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    const sl = SLASH_RE.exec(t);
    if (!sl) return null;
    const a = Number(sl[1]);
    const b = Number(sl[2]);
    return dayFirst ? validIso(Number(sl[3]), b, a) : validIso(Number(sl[3]), a, b);
  });
}

export function parseDevopsCsv(text: string): DevopsExport {
  // NUL is dropped: Postgres refuses it inside jsonb, and no field means it.
  const body = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split('\u0000').join('');
  const firstLine = body.split(/\r\n|\n|\r/, 1)[0] ?? '';
  const delim = firstLine.includes(';') ? ';' : ',';
  const rows = parseRows(body, delim);
  if (rows.length === 0) throw new PlanImportError('not-a-devops-extract');

  const columns = rows[0].map((h) => h.trim());
  const keys = columns.map((h) => h.toLowerCase());
  const col = (name: string): number => keys.indexOf(name);

  const iId = col('id');
  const iType = col('work item type');
  const iState = col('state');
  if (iId < 0 && iType < 0 && iState < 0) throw new PlanImportError('not-a-devops-extract');
  const iTitle = col('title');
  for (const [name, idx] of [
    ['ID', iId],
    ['Work Item Type', iType],
    ['Title', iTitle],
    ['State', iState],
  ] as const) {
    if (idx < 0) throw new PlanImportError('missing-column', name);
  }
  const iEffort = col('effort');
  const iParent = col('parent');
  const iClosed = col('closed date');
  const iActivated = col('activated date');
  const tagCols = keys.flatMap((k, i) => (k === 'tags' ? [i] : []));

  const data = rows.slice(1).filter((r) => (r[iId] ?? '').trim() !== '');
  const cell = (r: string[], i: number): string => (i < 0 ? '' : (r[i] ?? ''));
  const closed = iClosed >= 0 ? resolveDateColumn(data.map((r) => cell(r, iClosed))) : [];
  const activated = iActivated >= 0 ? resolveDateColumn(data.map((r) => cell(r, iActivated))) : [];

  const all: DevopsItem[] = data.map((r, n) => ({
    id: cell(r, iId).trim(),
    type: cell(r, iType).trim(),
    title: cell(r, iTitle).trim(),
    effort: parseEffort(cell(r, iEffort)),
    state: cell(r, iState).trim(),
    parent: cell(r, iParent).trim() || null,
    tags: splitTags(tagCols.map((i) => cell(r, i))),
    closedDate: closed[n] ?? null,
    activatedDate: activated[n] ?? null,
  }));

  // ONE ROW PER ID, the first kept. A query that joins links can repeat a work
  // item, and a repeated story would be counted twice in every effort sum.
  const seenIds = new Set<string>();
  const items = all.filter((i) => !seenIds.has(i.id) && (seenIds.add(i.id), true));

  return { kind: 'devops', columns, items };
}
