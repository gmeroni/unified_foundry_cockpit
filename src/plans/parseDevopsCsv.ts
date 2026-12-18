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
//     de-duplicated (exact text, first position kept). An extract that went
//     through European Excel heads the spill columns with NOTHING ("Tags;;;"),
//     so a blank-headed column after the first Tags is a tag cell too.
//
// A ROW A `;` INSIDE ITS TITLE SPLIT (seen 2026-12-18, four rows). The title
// is cut at the `;`, the named columns after it are empty, and the rest of the
// line -- title tail, effort, state, closed date, ASSIGNED TO, parent, tags --
// arrives comma-joined in one spill cell. Such a row has an empty State. It is
// rebuilt when its tail holds exactly one known state (one some well-formed row
// carries); Assigned To is cut out by position, between the closed date and the
// last numeric field (the parent), and never read. Anything less certain is
// SKIPPED and reported: a skipped row costs one story, a misread one costs a
// leaked name. The spill cell is never read as tags, which is what would have
// stored the email in it.
//
// NO EMAIL ADDRESS LEAVES THIS FILE. A tag carrying one is dropped and one in a
// title is cut out, whatever row it came from. db/sources.ts does the same on
// the server, so a payload built elsewhere cannot store one either.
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
// than silently wrong.
//   An extract opened and saved in European Excel MIXES two spellings in one
// column: `7/27/2026 11:41:11 AM` where Excel could not read the date as D/M
// (day > 12, left as text), and `08/10/2026 17:15` where it could (both parts
// <= 12, rewritten in its own format). The digits keep their US order, so the
// rule above still reads both correctly: no cell has a first part > 12, and
// the text ones prove M/D. Read `08/10` as D/M and every such date moves. The time of day is dropped: every consumer buckets by
// day or week. Anything unparseable, or not a real calendar date, is null.
//
// EFFORT: '' and non-numeric are null; `,` and `.` are both decimal marks. A
// thousands-grouped value ("1.234,5") is non-numeric and so null -- an Effort of
// that size is an Epic's euro figure, which no consumer counts anyway.
//
// Pure: text in, value out.

import type { DevopsCleaning, DevopsExport, DevopsItem, IsoDate } from '@/domain/plan';
import { PlanImportError } from './errors';
import { hasEmail, stripEmails } from './privacy';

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

interface DateColumn {
  dates: (IsoDate | null)[];
  /** Null when no cell is an a/b/yyyy date. */
  order: 'month-first' | 'day-first' | null;
}

/** One whole column of raw date text -> ISO dates, the D/M vs M/D order decided once. */
function resolveDateColumn(values: string[]): DateColumn {
  // Proof of D/M wins; proof of M/D and no proof at all both leave the default.
  const slashes = values.map((v) => SLASH_RE.exec(v.trim())).filter((m) => m !== null);
  const dayFirst = slashes.some((m) => Number(m[1]) > 12);
  const order = slashes.length === 0 ? null : dayFirst ? 'day-first' : 'month-first';
  const dates = values.map((v) => {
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
  return { dates, order };
}

const DEFAULT_STATES = [
  'new',
  'active',
  'in progress',
  'pr/testing',
  'blocked',
  'resolved',
  'completed',
  'closed',
  'done',
  'removed',
];

interface Rebuilt {
  titleTail: string;
  effort: string;
  state: string;
  closed: string;
  parent: string;
  tags: string;
}

/**
 * The comma-joined tail of a row a `;` in its title split, read by position
 * around its one state token. Null unless every field lands where it must.
 */
function rebuildTail(tail: string, states: ReadonlySet<string>): Rebuilt | null {
  const parts = tail.split(',');
  const at = parts.flatMap((p, i) => (i >= 1 && states.has(p.trim().toLowerCase()) ? [i] : []));
  if (at.length !== 1) return null;
  const s = at[0];
  const effort = parts[s - 1].trim();
  const closed = (parts[s + 1] ?? '').trim();
  if (effort !== '' && parseEffort(effort) === null) return null;
  if (closed !== '' && !SLASH_RE.test(closed) && !ISO_RE.test(closed)) return null;
  // Assigned To sits between the closed date and the parent and may hold
  // commas of its own ("Last, First"); the parent is the last all-digit field.
  const rest = parts.slice(s + 2);
  let pi = -1;
  for (let i = rest.length - 1; i >= 0; i -= 1) {
    if (/^\d+$/.test(rest[i].trim())) {
      pi = i;
      break;
    }
  }
  if (pi < 0) return null;
  return {
    titleTail: parts
      .slice(0, s - 1)
      .join(',')
      .trim(),
    effort,
    state: parts[s].trim(),
    closed,
    parent: rest[pi].trim(),
    tags: rest.slice(pi + 1).join(','),
  };
}

/** The clean payload, and what cleaning it did (for the import review). */
export interface CleanedDevops {
  payload: DevopsExport;
  cleaning: DevopsCleaning;
}

export function parseDevopsCsv(text: string): DevopsExport {
  return cleanDevopsCsv(text).payload;
}

export function cleanDevopsCsv(text: string): CleanedDevops {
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
  const firstTags = keys.indexOf('tags');
  const tagCols = keys.flatMap((k, i) =>
    k === 'tags' || (k === '' && firstTags >= 0 && i > firstTags) ? [i] : [],
  );
  const named = new Set(
    [iId, iType, iTitle, iState, iEffort, iParent, iClosed, iActivated].filter((i) => i >= 0),
  );
  const notRead = columns.filter((h, i) => h !== '' && !named.has(i) && keys[i] !== 'tags');

  const data = rows.slice(1).filter((r) => (r[iId] ?? '').trim() !== '');
  const cell = (r: string[], i: number): string => (i < 0 ? '' : (r[i] ?? ''));

  // The states well-formed rows carry: what a split row's tail may name.
  const states = new Set(DEFAULT_STATES);
  for (const r of data) {
    const st = cell(r, iState).trim().toLowerCase();
    if (st !== '') states.add(st);
  }

  // Each row as the named fields it holds, a split row rebuilt or skipped.
  interface Raw {
    id: string;
    type: string;
    title: string;
    effort: string;
    state: string;
    parent: string;
    closed: string;
    activated: string;
    tagCells: string[];
  }
  const repaired: string[] = [];
  const skipped: string[] = [];
  const raws: Raw[] = [];
  for (const r of data) {
    const id = cell(r, iId).trim();
    const base: Raw = {
      id,
      type: cell(r, iType),
      title: cell(r, iTitle),
      effort: cell(r, iEffort),
      state: cell(r, iState),
      parent: cell(r, iParent),
      closed: cell(r, iClosed),
      activated: cell(r, iActivated),
      tagCells: tagCols.map((i) => cell(r, i)),
    };
    if (base.state.trim() !== '') {
      raws.push(base);
      continue;
    }
    // No state: a split row whose tail can be placed field by field, or
    // nothing safe to read. The named columns of a split row are empty.
    const spill = tagCols.filter((i) => i !== firstTags && cell(r, i).includes(','));
    const fixed = spill.length === 1 ? rebuildTail(cell(r, spill[0]), states) : null;
    if (fixed === null || base.effort.trim() !== '' || base.parent.trim() !== '') {
      skipped.push(id);
      continue;
    }
    repaired.push(id);
    raws.push({
      ...base,
      title: `${base.title.trim()}; ${fixed.titleTail}`,
      effort: fixed.effort,
      state: fixed.state,
      parent: fixed.parent,
      closed: fixed.closed,
      // The tail's tags, then any spill cells after the one it came in.
      tagCells: [fixed.tags, ...tagCols.filter((i) => i > spill[0]).map((i) => cell(r, i))],
    });
  }

  const closed = resolveDateColumn(raws.map((r) => (iClosed >= 0 ? r.closed : '')));
  const activated = resolveDateColumn(raws.map((r) => (iActivated >= 0 ? r.activated : '')));

  let emailsRemoved = 0;
  const all: DevopsItem[] = raws.map((r, n) => {
    const tags = splitTags(r.tagCells).filter((t) => {
      if (!hasEmail(t)) return true;
      emailsRemoved += 1;
      return false;
    });
    const title = stripEmails(r.title.trim());
    emailsRemoved += title.removed;
    return {
      id: r.id,
      type: r.type.trim(),
      title: title.text,
      effort: parseEffort(r.effort),
      state: r.state.trim(),
      parent: r.parent.trim() || null,
      tags,
      closedDate: closed.dates[n] ?? null,
      activatedDate: activated.dates[n] ?? null,
    };
  });

  // ONE ROW PER ID, the first kept. A query that joins links can repeat a work
  // item, and a repeated story would be counted twice in every effort sum.
  const seenIds = new Set<string>();
  const items = all.filter((i) => !seenIds.has(i.id) && (seenIds.add(i.id), true));

  const cellsOf = (dates: DateColumn, pick: (r: Raw) => string, present: boolean) => {
    const filled = present ? raws.filter((r) => pick(r).trim() !== '').length : 0;
    const read = dates.dates.filter((d) => d !== null).length;
    return { read, unreadable: filled - read };
  };
  const c = cellsOf(closed, (r) => r.closed, iClosed >= 0);
  const a = cellsOf(activated, (r) => r.activated, iActivated >= 0);

  return {
    payload: { kind: 'devops', columns, items },
    cleaning: {
      rowsRead: data.length,
      duplicatesDropped: all.length - items.length,
      repaired,
      skipped,
      notRead,
      emailsRemoved,
      dateOrder: closed.order ?? activated.order,
      datesRead: c.read + a.read,
      datesUnreadable: c.unreadable + a.unreadable,
    },
  };
}
