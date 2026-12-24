// Pure model of the activity log: turns the server's change entries into the
// lines a person reads. No React, no fetch.
//
// COALESCING AND COLLAPSING ARE CLIENT-SIDE (the server serves raw entries,
// newest first, 100 a page):
//   * CONSECUTIVE SAME-FIELD EDITS merge: edits to one field of one row by one
//     actor, each within 10 minutes of the group's oldest edit, become one line
//     from the OLDEST "from" to the NEWEST "to". Typing "5", "50", "55" into a
//     cell reads as one change. A merge whose from equals its to is dropped:
//     nothing changed.
//   * BULK BATCHES COLLAPSE: one opId that touched more than five rows is one
//     line, "changed N rows", or "shifted N rows by D working days" when every
//     row only moved both dates by the same number of working days.
// The key for a group is row + field + actor, and an unrelated line in between
// does not break it: a person editing two cells alternately still produced two
// field histories, not four edits.
//   * A TIME MACHINE RESTORE IS ONE LINE (RQ-0004): every entry whose opId
//     starts with `restore-` (db/timelinesRestore.ts) collapses to "<actor>
//     restored the board to <date time>", the time coming from the entries'
//     `restoredTo`.

import type { TlActivityEntry, TlPerson } from '@/domain/timelines';
import { TL_STATUS_LABEL } from '@/domain/timelines';
import { formatDate, toDay, workdays } from '@/features/timelines/engine';
import type { DateFormat } from '@/features/timelines/engine';

export const COALESCE_MS = 10 * 60 * 1000;
/** Every change a time machine restore writes has an opId with this prefix (db/timelinesRestore.ts). */
export const RESTORE_OP_PREFIX = 'restore-';
export const BULK_ROWS = 5;

export type ActivityRange = 'today' | '7' | '30' | '90';

export const RANGE_DAYS: Record<ActivityRange, number> = { today: 0, '7': 7, '30': 30, '90': 90 };
export const RANGE_LABEL: Record<ActivityRange, string> = {
  today: 'Today',
  '7': '7 days',
  '30': '30 days',
  '90': '90 days',
};

export interface RowRef {
  num: number;
  name: string;
}

export interface ActivityContext {
  /** Row lookup for the board; null for a row the board no longer holds. */
  row(id: string): RowRef | null;
  person(id: string): TlPerson | null;
  dateFormat: DateFormat;
  /** The workspace zone, for the time in a restore line. Defaults to UTC. */
  timeZone?: string;
}

export type ActivityKind =
  | 'field'
  | 'added'
  | 'deleted'
  | 'restored'
  | 'moved'
  | 'shifted'
  | 'bulk'
  | 'restoredBoard'
  | 'other';

export interface ActivityLine {
  key: string;
  /** ISO instant of the newest change in the line. */
  at: string;
  actor: string;
  kind: ActivityKind;
  rowId: string | null;
  num: number | null;
  rowName: string | null;
  field: string | null;
  fieldLabel: string | null;
  from: string | null;
  to: string | null;
  count: number;
  days: number;
  /** For 'other': the finished sentence tail. For 'restoredBoard': the date and time restored to. */
  text: string;
  /** For 'moved': the new parent's name. */
  parentName: string | null;
}

const FIELD_LABEL: Record<string, string> = {
  name: 'Name',
  color: 'Colour',
  ownerId: 'Owner',
  coOwnerId: 'Co-owner',
  status: 'Status',
  statusOverride: 'Status',
  start: 'Start',
  end: 'End',
  pct: '% done',
  effortTenths: 'Effort',
  milestone: 'Milestone',
  tags: 'Tags',
  adoId: 'ADO',
  position: 'Position',
  parentId: 'Group',
  // Board fields that name a person (RQ-0018). `leadId` is the retired board Lead:
  // changes recorded before migration 0017 still carry it.
  functionalContactId: 'Functional contact',
  backendContactId: 'Backend contact',
  frontendContactId: 'Frontend contact',
  leadId: 'Lead (retired)',
};

export const fieldLabel = (f: string): string => FIELD_LABEL[f] ?? f;

/** Board fields naming a person: Activity spells each change out, with names. */
const BOARD_PERSON_FIELDS: ReadonlySet<string> = new Set([
  'functionalContactId',
  'backendContactId',
  'frontendContactId',
  'leadId',
]);

const NONE = 'none';

export function formatValue(field: string, v: unknown, ctx: ActivityContext): string {
  if (v === null || v === undefined || v === '') return NONE;
  switch (field) {
    case 'start':
    case 'end':
      return typeof v === 'string' ? formatDate(v, ctx.dateFormat) : String(v);
    case 'status':
    case 'statusOverride':
      return TL_STATUS_LABEL[v as keyof typeof TL_STATUS_LABEL] ?? String(v);
    case 'ownerId':
    case 'coOwnerId':
    case 'functionalContactId':
    case 'backendContactId':
    case 'frontendContactId':
    case 'leadId':
      return typeof v === 'string' ? (ctx.person(v)?.name ?? 'Former person') : String(v);
    case 'pct':
      return `${String(v)}%`;
    case 'effortTenths':
      return typeof v === 'number' ? `${v / 10} MD` : String(v);
    case 'milestone':
      return v === true ? 'yes' : 'no';
    case 'tags':
      return Array.isArray(v) ? (v.length === 0 ? NONE : v.join(', ')) : String(v);
    default:
      return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
}

/** The calendar day an instant falls on in `timeZone`, as 'YYYY-MM-DD'. */
export function dayOf(at: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(at));
  } catch {
    return at.slice(0, 10);
  }
}

/** 'HH:mm' of an instant in `timeZone`. */
export function timeOf(at: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(at));
  } catch {
    return at.slice(11, 16);
  }
}

/** First day (inclusive) of a range, given today's date. */
export function rangeStart(range: ActivityRange, today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - RANGE_DAYS[range]);
  return d.toISOString().slice(0, 10);
}

function blank(
  over: Partial<ActivityLine> & Pick<ActivityLine, 'key' | 'at' | 'actor' | 'kind'>,
): ActivityLine {
  return {
    rowId: null,
    num: null,
    rowName: null,
    field: null,
    fieldLabel: null,
    from: null,
    to: null,
    count: 0,
    days: 0,
    text: '',
    parentName: null,
    ...over,
  };
}

interface Atom {
  entry: TlActivityEntry;
  field: string;
  from: unknown;
  to: unknown;
  ms: number;
}

const ms = (at: string): number => new Date(at).getTime();

function shiftOf(entries: readonly TlActivityEntry[]): number | null {
  let days: number | null = null;
  for (const e of entries) {
    const keys = Object.keys(e.fields);
    if (e.op !== 'update' || keys.length !== 2 || !('start' in e.fields) || !('end' in e.fields)) {
      return null;
    }
    const s = e.fields.start;
    const t = e.fields.end;
    if (typeof s.from !== 'string' || typeof s.to !== 'string') return null;
    if (typeof t.from !== 'string' || typeof t.to !== 'string') return null;
    const d1 = workdays(toDay(s.from), toDay(s.to));
    const d2 = workdays(toDay(t.from), toDay(t.to));
    if (d1 !== d2) return null;
    if (days !== null && days !== d1) return null;
    days = d1;
  }
  return days;
}

/**
 * Entries (newest first) as display lines (newest first). `batchRows` counts a
 * batch's rows from the entries on screen, so a batch split across a page edge
 * collapses only once its rows are loaded; the lines of a partial batch stay
 * individual.
 */
export function buildLines(
  entries: readonly TlActivityEntry[],
  ctx: ActivityContext,
): ActivityLine[] {
  const actorOf = (e: TlActivityEntry): string => e.actorName ?? 'Former user';

  // Bulk batches: same opId, row entities only, more than BULK_ROWS distinct rows.
  const byOp = new Map<string, TlActivityEntry[]>();
  for (const e of entries) {
    if (e.entity !== 'row') continue;
    const list = byOp.get(e.opId);
    if (list) list.push(e);
    else byOp.set(e.opId, [e]);
  }
  const bulk = new Map<string, TlActivityEntry[]>();
  for (const [op, list] of byOp) {
    if (new Set(list.map((e) => e.entityId)).size > BULK_ROWS) bulk.set(op, list);
  }

  const out: ActivityLine[] = [];
  const open = new Map<string, { line: ActivityLine; oldest: number }>();
  const emittedBulk = new Set<string>();
  const emittedRestore = new Set<string>();

  for (const e of entries) {
    const actor = actorOf(e);
    if (e.opId.startsWith(RESTORE_OP_PREFIX)) {
      if (emittedRestore.has(e.opId)) continue;
      emittedRestore.add(e.opId);
      const tz = ctx.timeZone ?? 'UTC';
      out.push(
        blank({
          key: `restore:${e.opId}`,
          at: e.at,
          actor,
          kind: 'restoredBoard',
          text: e.restoredTo
            ? `${formatDate(dayOf(e.restoredTo, tz), ctx.dateFormat)} ${timeOf(e.restoredTo, tz)}`
            : '',
        }),
      );
      continue;
    }
    if (e.entity === 'row' && bulk.has(e.opId)) {
      if (emittedBulk.has(e.opId)) continue;
      emittedBulk.add(e.opId);
      const list = bulk.get(e.opId) as TlActivityEntry[];
      const rows = new Set(list.map((x) => x.entityId)).size;
      const shift = shiftOf(list);
      out.push(
        blank({
          key: `bulk:${e.opId}`,
          at: e.at,
          actor,
          kind: shift === null ? 'bulk' : 'shifted',
          count: rows,
          days: shift ?? 0,
        }),
      );
      continue;
    }

    if (e.entity === 'board' && e.op === 'update') {
      // A key contact change reads "changed Functional contact on the board from A to B";
      // any other board field still reads "changed the board".
      const named = Object.entries(e.fields).filter(([f]) => BOARD_PERSON_FIELDS.has(f));
      for (const [field, ft] of named) {
        out.push(
          blank({
            key: `${e.rev}:${e.seq}:${field}`,
            at: e.at,
            actor,
            kind: 'field',
            rowName: 'the board',
            field,
            fieldLabel: fieldLabel(field),
            from: formatValue(field, ft.from, ctx),
            to: formatValue(field, ft.to, ctx),
          }),
        );
      }
      if (named.length > 0 && named.length === Object.keys(e.fields).length) continue;
    }

    if (e.entity !== 'row') {
      const verb =
        e.op === 'create'
          ? 'added'
          : e.op === 'delete'
            ? 'removed'
            : e.op === 'restore'
              ? 'restored'
              : 'changed';
      const what =
        e.entity === 'dependency'
          ? 'a dependency'
          : e.entity === 'link'
            ? 'a quotation link'
            : e.entity === 'baseline'
              ? 'a baseline'
              : e.entity === 'board'
                ? 'the board'
                : `a ${e.entity}`;
      out.push(
        blank({
          key: `${e.rev}:${e.seq}`,
          at: e.at,
          actor,
          kind: 'other',
          text: `${verb} ${what}`,
        }),
      );
      continue;
    }

    const ref = ctx.row(e.entityId);
    const after = (e.after ?? null) as { num?: number; name?: string } | null;
    const num = ref?.num ?? after?.num ?? null;
    const name = ref?.name ?? after?.name ?? null;
    const base = { rowId: e.entityId, num, rowName: name };

    if (e.op === 'create' || e.op === 'delete' || e.op === 'restore') {
      out.push(
        blank({
          key: `${e.rev}:${e.seq}`,
          at: e.at,
          actor,
          kind: e.op === 'create' ? 'added' : e.op === 'delete' ? 'deleted' : 'restored',
          ...base,
        }),
      );
      continue;
    }

    if (e.op === 'move') {
      const parentId = (e.after as { parentId?: string | null } | null)?.parentId ?? null;
      out.push(
        blank({
          key: `${e.rev}:${e.seq}`,
          at: e.at,
          actor,
          kind: 'moved',
          parentName: parentId === null ? null : (ctx.row(parentId)?.name ?? null),
          ...base,
        }),
      );
      continue;
    }

    const atoms: Atom[] = Object.entries(e.fields)
      .filter(([f]) => f !== 'position')
      .map(([field, ft]) => ({ entry: e, field, from: ft.from, to: ft.to, ms: ms(e.at) }));
    for (const a of atoms) {
      const key = `${e.entityId}|${a.field}|${e.actor ?? ''}`;
      const g = open.get(key);
      if (g && g.oldest - a.ms <= COALESCE_MS) {
        g.line.from = formatValue(a.field, a.from, ctx);
        g.oldest = a.ms;
        continue;
      }
      const line = blank({
        key: `${e.rev}:${e.seq}:${a.field}`,
        at: e.at,
        actor,
        kind: 'field',
        field: a.field,
        fieldLabel: fieldLabel(a.field),
        from: formatValue(a.field, a.from, ctx),
        to: formatValue(a.field, a.to, ctx),
        ...base,
      });
      open.set(key, { line, oldest: a.ms });
      out.push(line);
    }
  }
  return out.filter((l) => !(l.kind === 'field' && l.from === l.to));
}

/** The line as one plain sentence (tests, aria-labels). */
export function lineText(l: ActivityLine): string {
  const row = l.num === null ? (l.rowName ?? 'a row') : `#${l.num} ${l.rowName ?? ''}`.trim();
  switch (l.kind) {
    case 'field':
      return `${l.actor} changed ${l.fieldLabel} on ${row} from ${l.from} to ${l.to}`;
    case 'added':
      return `${l.actor} added ${row}`;
    case 'deleted':
      return `${l.actor} deleted ${row}`;
    case 'restored':
      return `${l.actor} restored ${row}`;
    case 'moved':
      return l.parentName === null
        ? `${l.actor} moved ${row}`
        : `${l.actor} moved ${row} into ${l.parentName}`;
    case 'shifted':
      return `${l.actor} shifted ${l.count} rows by ${l.days} working ${Math.abs(l.days) === 1 ? 'day' : 'days'}`;
    case 'bulk':
      return `${l.actor} changed ${l.count} rows`;
    case 'restoredBoard':
      return l.text
        ? `${l.actor} restored the board to ${l.text}`
        : `${l.actor} restored the board to an earlier version`;
    case 'other':
      return `${l.actor} ${l.text}`;
  }
}

export interface DayGroup {
  day: string;
  lines: ActivityLine[];
}

/** Lines grouped by calendar day in the workspace zone, newest day first. */
export function groupByDay(lines: readonly ActivityLine[], timeZone: string): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const l of lines) {
    const day = dayOf(l.at, timeZone);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.lines.push(l);
    else groups.push({ day, lines: [l] });
  }
  return groups;
}

/** 'Thursday 17 December' for a 'YYYY-MM-DD' day. */
export function dayHeading(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(d);
}

/** The activity URL for a board. */
export function activityUrl(
  boardId: string,
  q: { day?: string | null; row?: string | null; cursor?: string | null } = {},
): string {
  const p = new URLSearchParams();
  if (q.day) p.set('day', q.day);
  if (q.row) p.set('row', q.row);
  if (q.cursor) p.set('cursor', q.cursor);
  const s = p.toString();
  return `/api/timelines/boards/${encodeURIComponent(boardId)}/activity${s ? `?${s}` : ''}`;
}
