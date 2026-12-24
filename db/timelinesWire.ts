// The parsed schema for every Timelines write: what a body sent to
// /api/timelines has to be before db/timelinesOps.ts sees it.
//
// SHAPE HERE, MEANING THERE. The split db/sources.ts draws. This file checks
// that every field is present and of its type, that enums are members, that
// numbers are integers inside their range, that dates are real calendar days
// in 2000-2100 and that strings fit their caps. Whether a parent exists, a
// link closes a cycle or a number is free is the applier's question, answered
// per op with a sentence, because those depend on the board as it stands.
//
// NORMALISED ON THE WAY IN. Free text is trimmed and loses anything shaped like
// an email address (src/importers/privacy.ts, the one definition both ends share),
// tags lose their empty entries, and optional text that trims to nothing
// becomes null. The SAME normalisation runs on a patch's `from` as on its `to`,
// so a client that sent the raw text still compares equal to what was stored.
//
// A BAD SHAPE REFUSES THE WHOLE BATCH (400), a bad meaning refuses one op.
// A client that sends an unknown op kind or an unknown field is out of date,
// and applying the half of its batch this file understands would be worse
// than applying none of it.
//
// EVERY ERROR NAMES A PATH AND A REQUIREMENT, NEVER A VALUE, as db/wire.ts
// does: the message goes back over the network in a 400, and one that quoted
// the body would reflect it.
//
// PORTABLE UNDER BARE NODE (db/portability.test.ts): no `@/` aliases, no enums,
// no parameter properties, relative imports with their extension.

import {
  EFFORT_TENTHS_SCALE,
  TL_DEP_TYPES,
  TL_STATUSES,
  type BoardCopyReset,
  type FieldPatch,
  type TlBoardEditable,
  type TlBoardOp,
  type TlDepStrictness,
  type TlOpBatch,
  type TlPersonEditable,
  type TlPlacement,
  type TlRowCreate,
  type TlRowEditable,
  type TlWorkspaceOp,
  type TlWorkspaceSettings,
} from '../src/domain/timelines.ts';
import { stripEmails } from '../src/importers/privacy.ts';

/** How many messages a 400 carries; the same ceiling as db/wire.ts. */
export const MAX_WIRE_ERRORS = 20;

/** Ops per batch. A paste of a whole board is a few hundred rows. */
export const MAX_OPS_PER_BATCH = 500;

/** A client-minted id: nanoid-shaped. */
export const ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

/** A cockpit Project.id (a soft reference; the seed uses `prj-01`). */
export const PROJECT_ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;

export const NAME_MAX = 255;
export const LABEL_MAX = 120;
export const TAGS_PER_ROW_MAX = 50;
export const TAG_MAX = 60;
export const URL_MAX = 500;
export const LAG_MAX = 365;
export const INT32_MAX = 2147483647;

export type WireResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly string[] };

/** POST /api/timelines/boards. `from` duplicates an existing board. */
export interface BoardCreateBody {
  opId: string;
  name: string;
  from: { boardId: string; withRows: boolean; reset?: BoardCopyReset } | null;
}

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

interface Errors {
  push(message: string): void;
  readonly messages: string[];
}

function collector(): Errors {
  const messages: string[] = [];
  return {
    messages,
    push: (message: string) => {
      if (messages.length < MAX_WIRE_ERRORS) messages.push(message);
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One normalised value, or the requirement it failed (no value quoted). */
type Norm = { ok: true; value: unknown } | { ok: false; need: string };

type Normaliser = (value: unknown) => Norm;

const ok = (value: unknown): Norm => ({ ok: true, value });
const fail = (need: string): Norm => ({ ok: false, need });

/** Trimmed, emails cut out. */
export function cleanText(text: string): string {
  return stripEmails(text.trim()).text.trim();
}

function text(max: number, opts: { required?: boolean; nullable?: boolean } = {}): Normaliser {
  return (value) => {
    if (value === null && opts.nullable === true) return ok(null);
    if (typeof value !== 'string') {
      return fail(opts.nullable === true ? 'must be a string or null' : 'must be a string');
    }
    const cleaned = cleanText(value);
    if (cleaned.length > max) return fail(`must be at most ${max} characters`);
    if (cleaned === '') {
      if (opts.nullable === true) return ok(null);
      if (opts.required === true) return fail('must not be empty');
    }
    return ok(cleaned);
  };
}

function id(opts: { nullable?: boolean } = {}): Normaliser {
  return (value) => {
    if (value === null && opts.nullable === true) return ok(null);
    if (typeof value === 'string' && ID_RE.test(value)) return ok(value);
    return fail(opts.nullable === true ? 'must be an id or null' : 'must be an id');
  };
}

/** `YYYY-MM-DD`, a real calendar day, in 2000-2100. */
export function isPlanDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  if (year < 2000 || year > 2100) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const date: Normaliser = (value) =>
  value === null || isPlanDate(value)
    ? ok(value)
    : fail('must be null or a date YYYY-MM-DD in 2000-2100');

function int(min: number, max: number, opts: { nullable?: boolean } = {}): Normaliser {
  return (value) => {
    if (value === null && opts.nullable === true) return ok(null);
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) {
      return ok(value);
    }
    return fail(
      `must be ${opts.nullable === true ? 'null or ' : ''}a whole number from ${min} to ${max}`,
    );
  };
}

function oneOf(values: readonly string[], opts: { nullable?: boolean } = {}): Normaliser {
  return (value) => {
    if (value === null && opts.nullable === true) return ok(null);
    if (typeof value === 'string' && values.includes(value)) return ok(value);
    return fail(`must be ${opts.nullable === true ? 'null or ' : ''}one of ${values.join(', ')}`);
  };
}

const bool: Normaliser = (value) =>
  typeof value === 'boolean' ? ok(value) : fail('must be true or false');

const effort: Normaliser = (value) =>
  value === null || (typeof value === 'number' && EFFORT_TENTHS_SCALE.includes(value))
    ? ok(value)
    : fail('must be null or 0, 5, or a multiple of 10 up to 300 (tenths of a man-day)');

/** A design-token name such as `tl-group-3`. Never free text. */
const token: Normaliser = (value) =>
  value === null || (typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value))
    ? ok(value)
    : fail('must be null or a colour token');

const tags: Normaliser = (value) => {
  if (!Array.isArray(value)) return fail('must be an array of strings');
  if (value.length > TAGS_PER_ROW_MAX) return fail(`must hold at most ${TAGS_PER_ROW_MAX} tags`);
  const out: string[] = [];
  for (const tag of value) {
    if (typeof tag !== 'string') return fail('must be an array of strings');
    if (tag.includes(';')) return fail('must not contain ";" in a tag');
    const cleaned = cleanText(tag);
    if (cleaned.length > TAG_MAX) return fail(`must hold tags of at most ${TAG_MAX} characters`);
    if (cleaned !== '') out.push(cleaned);
  }
  return ok(out);
};

const position = int(-INT32_MAX, INT32_MAX);
const level = int(1, 3);

const timezone: Normaliser = (value) => {
  if (typeof value !== 'string' || value.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) {
    return fail('must be an IANA time zone such as Europe/Rome');
  }
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value });
    return ok(value);
  } catch {
    return fail('must be an IANA time zone such as Europe/Rome');
  }
};

const httpsUrl: Normaliser = (value) => {
  if (value === null) return ok(null);
  if (typeof value !== 'string') return fail('must be null or an https URL');
  const trimmed = value.trim();
  if (trimmed === '') return ok(null);
  if (trimmed.length > URL_MAX || !/^https:\/\/[^\s"'<>]+$/.test(trimmed)) {
    return fail(`must be null or an https URL of at most ${URL_MAX} characters`);
  }
  try {
    new URL(trimmed);
  } catch {
    return fail('must be null or an https URL');
  }
  return ok(trimmed.replace(/\/+$/, ''));
};

/**
 * The Azure DevOps iteration path pattern (RQ-0005): optional, and when set it
 * must name a period and a sprint, or every row would get the same path.
 */
export const ITERATION_PATTERN_NEED = `must be null or text of at most ${NAME_MAX} characters containing {pp} and {sprint}`;

const iterationPattern: Normaliser = (value) => {
  if (value === null) return ok(null);
  if (typeof value !== 'string') return fail(ITERATION_PATTERN_NEED);
  const cleaned = cleanText(value);
  if (cleaned === '') return ok(null);
  if (cleaned.length > NAME_MAX || !cleaned.includes('{pp}') || !cleaned.includes('{sprint}')) {
    return fail(ITERATION_PATTERN_NEED);
  }
  return ok(cleaned);
};

// ---------------------------------------------------------------------------
// Field tables: one normaliser per editable field
// ---------------------------------------------------------------------------

type Spec<T> = { readonly [K in keyof T]-?: Normaliser };

export const ROW_FIELDS: Spec<TlRowEditable> = {
  name: text(NAME_MAX),
  color: token,
  ownerId: id({ nullable: true }),
  coOwnerId: id({ nullable: true }),
  status: oneOf(TL_STATUSES),
  statusOverride: oneOf(TL_STATUSES, { nullable: true }),
  start: date,
  end: date,
  pct: int(0, 100),
  effortTenths: effort,
  milestone: bool,
  tags,
  adoId: int(1, INT32_MAX, { nullable: true }),
};

export const BOARD_FIELDS: Spec<TlBoardEditable> = {
  name: text(NAME_MAX, { required: true }),
  functionalContactId: id({ nullable: true }),
  backendContactId: id({ nullable: true }),
  frontendContactId: id({ nullable: true }),
  plannedMdTenths: int(0, INT32_MAX, { nullable: true }),
  budgetGroupId: id({ nullable: true }),
  dependencyMode: oneOf(['none', 'flexible', 'strict']),
  workingDays: int(1, 127),
  adoFeatureId: int(1, INT32_MAX, { nullable: true }),
  adoAreaPath: text(NAME_MAX, { nullable: true }),
  position,
};

export const PERSON_FIELDS: Spec<TlPersonEditable> = {
  name: text(LABEL_MAX, { required: true }),
  fullName: text(LABEL_MAX, { nullable: true }),
  areaId: id({ nullable: true }),
  role: text(LABEL_MAX, { nullable: true }),
  kind: oneOf(['member', 'vendor']),
  color: token,
  active: bool,
};

const AREA_FIELDS: Spec<{ name: string; position: number }> = {
  name: text(LABEL_MAX, { required: true }),
  position,
};

const BUDGET_GROUP_FIELDS: Spec<{ name: string; plannedMdTenths: number | null }> = {
  name: text(LABEL_MAX, { required: true }),
  plannedMdTenths: int(0, INT32_MAX, { nullable: true }),
};

const SETTINGS_FIELDS: Spec<TlWorkspaceSettings> = {
  timezone,
  adoBaseUrl: httpsUrl,
  adoIterationPattern: iterationPattern,
};

const DEP_FIELDS: Spec<{ type: string; lagDays: number; strictness: string | null }> = {
  type: oneOf(TL_DEP_TYPES),
  lagDays: int(-LAG_MAX, LAG_MAX),
  // null = follow the board's mode
  strictness: oneOf(['flexible', 'strict'], { nullable: true }),
};

// ---------------------------------------------------------------------------
// Composite readers. Each returns undefined after pushing its errors.
// ---------------------------------------------------------------------------

function field(value: unknown, norm: Normaliser, at: string, e: Errors): unknown {
  const r = norm(value);
  if (!r.ok) {
    e.push(`${at} ${r.need}`);
    return undefined;
  }
  return r.value;
}

/** `{field: {from, to}}`; every field known, both sides present and valid. */
function patch<T>(raw: unknown, spec: Spec<T>, at: string, e: Errors): FieldPatch<T> | undefined {
  if (!isRecord(raw)) {
    e.push(`${at} must be an object of {from, to} pairs`);
    return undefined;
  }
  const keys = Object.keys(raw);
  if (keys.length === 0) {
    e.push(`${at} must name at least one field`);
    return undefined;
  }
  const out: Record<string, { from: unknown; to: unknown }> = {};
  let good = true;
  for (const key of keys) {
    const norm = (spec as Record<string, Normaliser>)[key];
    if (!Object.hasOwn(spec, key) || norm === undefined) {
      e.push(`${at} names a field that cannot be edited`);
      good = false;
      continue;
    }
    const pair = raw[key];
    if (!isRecord(pair) || !Object.hasOwn(pair, 'from') || !Object.hasOwn(pair, 'to')) {
      e.push(`${at}.${key} must be {from, to}`);
      good = false;
      continue;
    }
    const before = norm(pair.from);
    const after = norm(pair.to);
    if (!before.ok) e.push(`${at}.${key}.from ${before.need}`);
    if (!after.ok) e.push(`${at}.${key}.to ${after.need}`);
    if (!before.ok || !after.ok) {
      good = false;
      continue;
    }
    out[key] = { from: before.value, to: after.value };
  }
  return good ? (out as FieldPatch<T>) : undefined;
}

/** Optional fields of a create: each one present is checked; absent ones stay absent. */
function partial<T>(
  raw: Record<string, unknown>,
  spec: Spec<T>,
  at: string,
  e: Errors,
): Partial<T> | undefined {
  const out: Record<string, unknown> = {};
  let good = true;
  for (const key of Object.keys(spec)) {
    if (!Object.hasOwn(raw, key) || raw[key] === undefined) continue;
    const v = field(raw[key], (spec as Record<string, Normaliser>)[key]!, `${at}.${key}`, e);
    if (v === undefined) good = false;
    else out[key] = v;
  }
  return good ? (out as Partial<T>) : undefined;
}

function placement(raw: unknown, at: string, e: Errors): TlPlacement | undefined {
  if (!isRecord(raw)) {
    e.push(`${at} must be {parentId, level, position}`);
    return undefined;
  }
  const parentId = field(raw.parentId, id({ nullable: true }), `${at}.parentId`, e);
  const lvl = field(raw.level, level, `${at}.level`, e);
  const pos = field(raw.position, position, `${at}.position`, e);
  if (parentId === undefined || lvl === undefined || pos === undefined) return undefined;
  return { parentId: parentId as string | null, level: lvl as 1 | 2 | 3, position: pos as number };
}

function rowCreate(raw: unknown, at: string, e: Errors): TlRowCreate | undefined {
  if (!isRecord(raw)) {
    e.push(`${at} must be an object`);
    return undefined;
  }
  const rowId = field(raw.id, id(), `${at}.id`, e);
  const place = placement(raw, at, e);
  let num: number | undefined;
  let good = rowId !== undefined && place !== undefined;
  if (raw.num !== undefined && raw.num !== null) {
    const n = field(raw.num, int(1, INT32_MAX), `${at}.num`, e);
    if (n === undefined) good = false;
    else num = n as number;
  }
  const fields = partial(raw, ROW_FIELDS, at, e);
  if (!good || fields === undefined || place === undefined) return undefined;
  return {
    ...fields,
    ...place,
    id: rowId as string,
    ...(num === undefined ? {} : { num }),
  };
}

function boardOp(raw: unknown, at: string, e: Errors): TlBoardOp | undefined {
  if (!isRecord(raw)) {
    e.push(`${at} must be an object`);
    return undefined;
  }
  const idOf = (key = 'id') => field(raw[key], id(), `${at}.${key}`, e) as string | undefined;
  switch (raw.kind) {
    case 'board.update': {
      const fields = patch(raw.fields, BOARD_FIELDS, `${at}.fields`, e);
      return fields === undefined ? undefined : { kind: 'board.update', fields };
    }
    case 'board.archive':
    case 'board.restore':
    case 'board.delete':
      return { kind: raw.kind };
    case 'row.create': {
      const row = rowCreate(raw.row, `${at}.row`, e);
      return row === undefined ? undefined : { kind: 'row.create', row };
    }
    case 'row.update': {
      const rowId = idOf();
      const fields = patch(raw.fields, ROW_FIELDS, `${at}.fields`, e);
      return rowId === undefined || fields === undefined
        ? undefined
        : { kind: 'row.update', id: rowId, fields };
    }
    case 'row.move': {
      const rowId = idOf();
      const from = placement(raw.from, `${at}.from`, e);
      const to = placement(raw.to, `${at}.to`, e);
      return rowId === undefined || from === undefined || to === undefined
        ? undefined
        : { kind: 'row.move', id: rowId, from, to };
    }
    case 'row.delete':
    case 'row.restore':
    case 'dep.delete':
    case 'baseline.delete': {
      const target = idOf();
      return target === undefined ? undefined : { kind: raw.kind, id: target };
    }
    case 'dep.create': {
      const dep = raw.dep;
      if (!isRecord(dep)) {
        e.push(`${at}.dep must be an object`);
        return undefined;
      }
      const depId = field(dep.id, id(), `${at}.dep.id`, e);
      const predId = field(dep.predId, id(), `${at}.dep.predId`, e);
      const succId = field(dep.succId, id(), `${at}.dep.succId`, e);
      const type = field(dep.type, DEP_FIELDS.type, `${at}.dep.type`, e);
      const lagDays = field(dep.lagDays, DEP_FIELDS.lagDays, `${at}.dep.lagDays`, e);
      // Absent = null: a client that predates per-link strictness still works.
      const strictness = field(
        dep.strictness === undefined ? null : dep.strictness,
        DEP_FIELDS.strictness,
        `${at}.dep.strictness`,
        e,
      );
      if ([depId, predId, succId, type, lagDays, strictness].some((v) => v === undefined))
        return undefined;
      return {
        kind: 'dep.create',
        dep: {
          id: depId as string,
          predId: predId as string,
          succId: succId as string,
          type: type as 'FS' | 'SS' | 'FF' | 'SF',
          lagDays: lagDays as number,
          strictness: strictness as TlDepStrictness | null,
        },
      };
    }
    case 'dep.update': {
      const depId = idOf();
      const fields = patch(raw.fields, DEP_FIELDS, `${at}.fields`, e);
      return depId === undefined || fields === undefined
        ? undefined
        : {
            kind: 'dep.update',
            id: depId,
            fields: fields as FieldPatch<{
              type: 'FS' | 'SS' | 'FF' | 'SF';
              lagDays: number;
              strictness: TlDepStrictness | null;
            }>,
          };
    }
    case 'baseline.create': {
      const baselineId = idOf();
      const name = field(raw.name, text(LABEL_MAX, { required: true }), `${at}.name`, e);
      return baselineId === undefined || name === undefined
        ? undefined
        : { kind: 'baseline.create', id: baselineId, name: name as string };
    }
    case 'link.add':
    case 'link.remove': {
      if (typeof raw.projectId !== 'string' || !PROJECT_ID_RE.test(raw.projectId)) {
        e.push(`${at}.projectId must be a quotation id`);
        return undefined;
      }
      return { kind: raw.kind, projectId: raw.projectId };
    }
    default:
      e.push(`${at}.kind is not a known board operation`);
      return undefined;
  }
}

function workspaceOp(raw: unknown, at: string, e: Errors): TlWorkspaceOp | undefined {
  if (!isRecord(raw)) {
    e.push(`${at} must be an object`);
    return undefined;
  }
  const idOf = (key = 'id') => field(raw[key], id(), `${at}.${key}`, e) as string | undefined;
  switch (raw.kind) {
    case 'person.create': {
      const p = raw.person;
      if (!isRecord(p)) {
        e.push(`${at}.person must be an object`);
        return undefined;
      }
      const personId = field(p.id, id(), `${at}.person.id`, e);
      const rest = partial(p, PERSON_FIELDS, `${at}.person`, e);
      if (rest !== undefined && rest.name === undefined) {
        e.push(`${at}.person.name must be a string`);
      }
      if (personId === undefined || rest === undefined || rest.name === undefined) {
        return undefined;
      }
      return {
        kind: 'person.create',
        person: { ...rest, id: personId as string, name: rest.name },
      };
    }
    case 'person.update': {
      const personId = idOf();
      const fields = patch(raw.fields, PERSON_FIELDS, `${at}.fields`, e);
      return personId === undefined || fields === undefined
        ? undefined
        : { kind: 'person.update', id: personId, fields };
    }
    case 'person.delete': {
      const personId = idOf();
      const reassignTo = field(raw.reassignTo, id({ nullable: true }), `${at}.reassignTo`, e);
      return personId === undefined || reassignTo === undefined
        ? undefined
        : { kind: 'person.delete', id: personId, reassignTo: reassignTo as string | null };
    }
    case 'area.create': {
      const a = raw.area;
      if (!isRecord(a)) {
        e.push(`${at}.area must be an object`);
        return undefined;
      }
      const areaId = field(a.id, id(), `${at}.area.id`, e);
      const name = field(a.name, AREA_FIELDS.name, `${at}.area.name`, e);
      const pos = field(a.position, AREA_FIELDS.position, `${at}.area.position`, e);
      if (areaId === undefined || name === undefined || pos === undefined) return undefined;
      return {
        kind: 'area.create',
        area: { id: areaId as string, name: name as string, position: pos as number },
      };
    }
    case 'area.update': {
      const areaId = idOf();
      const fields = patch(raw.fields, AREA_FIELDS, `${at}.fields`, e);
      return areaId === undefined || fields === undefined
        ? undefined
        : { kind: 'area.update', id: areaId, fields };
    }
    case 'area.delete':
    case 'budgetGroup.delete': {
      const target = idOf();
      return target === undefined ? undefined : { kind: raw.kind, id: target };
    }
    case 'budgetGroup.create': {
      const g = raw.group;
      if (!isRecord(g)) {
        e.push(`${at}.group must be an object`);
        return undefined;
      }
      const groupId = field(g.id, id(), `${at}.group.id`, e);
      const name = field(g.name, BUDGET_GROUP_FIELDS.name, `${at}.group.name`, e);
      const md = field(
        g.plannedMdTenths ?? null,
        BUDGET_GROUP_FIELDS.plannedMdTenths,
        `${at}.group.plannedMdTenths`,
        e,
      );
      if (groupId === undefined || name === undefined || md === undefined) return undefined;
      return {
        kind: 'budgetGroup.create',
        group: {
          id: groupId as string,
          name: name as string,
          plannedMdTenths: md as number | null,
        },
      };
    }
    case 'budgetGroup.update': {
      const groupId = idOf();
      const fields = patch(raw.fields, BUDGET_GROUP_FIELDS, `${at}.fields`, e);
      return groupId === undefined || fields === undefined
        ? undefined
        : { kind: 'budgetGroup.update', id: groupId, fields };
    }
    case 'settings.update': {
      const fields = patch(raw.fields, SETTINGS_FIELDS, `${at}.fields`, e);
      return fields === undefined ? undefined : { kind: 'settings.update', fields };
    }
    default:
      e.push(`${at}.kind is not a known workspace operation`);
      return undefined;
  }
}

function batch<Op>(
  raw: unknown,
  readOp: (raw: unknown, at: string, e: Errors) => Op | undefined,
): WireResult<TlOpBatch<Op>> {
  const e = collector();
  if (!isRecord(raw)) return { ok: false, errors: ['body must be an object'] };
  const opId = field(raw.opId, id(), 'opId', e);
  const baseRev = field(raw.baseRev, int(0, INT32_MAX), 'baseRev', e);
  const ops: Op[] = [];
  if (!Array.isArray(raw.ops) || raw.ops.length === 0 || raw.ops.length > MAX_OPS_PER_BATCH) {
    e.push(`ops must be an array of 1 to ${MAX_OPS_PER_BATCH} operations`);
  } else {
    raw.ops.forEach((op: unknown, i: number) => {
      const parsed = readOp(op, `ops[${i}]`, e);
      if (parsed !== undefined) ops.push(parsed);
    });
  }
  if (e.messages.length > 0 || opId === undefined || baseRev === undefined) {
    return { ok: false, errors: e.messages.length > 0 ? e.messages : ['body is not a batch'] };
  }
  return { ok: true, value: { opId: opId as string, baseRev: baseRev as number, ops } };
}

/** `{opId, baseRev, ops}` for POST /api/timelines/boards/:id/ops. */
export function parseBoardOpBatch(raw: unknown): WireResult<TlOpBatch<TlBoardOp>> {
  return batch(raw, boardOp);
}

/** `{opId, baseRev, ops}` for POST /api/timelines/workspace/ops. */
export function parseWorkspaceOpBatch(raw: unknown): WireResult<TlOpBatch<TlWorkspaceOp>> {
  return batch(raw, workspaceOp);
}

/** `{opId, name, from?: {boardId, withRows, reset?: {dates, owners, progress}}}` for POST /api/timelines/boards. */
export function parseBoardCreate(raw: unknown): WireResult<BoardCreateBody> {
  const e = collector();
  if (!isRecord(raw)) return { ok: false, errors: ['body must be an object'] };
  const opId = field(raw.opId, id(), 'opId', e);
  const name = field(raw.name, BOARD_FIELDS.name, 'name', e);
  let from: BoardCreateBody['from'] = null;
  if (raw.from !== undefined && raw.from !== null) {
    if (!isRecord(raw.from)) {
      e.push('from must be {boardId, withRows}');
    } else {
      const boardId = field(raw.from.boardId, id(), 'from.boardId', e);
      const withRows = field(raw.from.withRows, bool, 'from.withRows', e);
      let reset: BoardCopyReset | undefined;
      const rawReset = raw.from.reset;
      if (rawReset !== undefined && rawReset !== null) {
        if (!isRecord(rawReset)) {
          e.push('from.reset must be {dates, owners, progress}');
        } else {
          const dates = field(rawReset.dates, bool, 'from.reset.dates', e);
          const owners = field(rawReset.owners, bool, 'from.reset.owners', e);
          const progress = field(rawReset.progress, bool, 'from.reset.progress', e);
          if (dates !== undefined && owners !== undefined && progress !== undefined) {
            reset = {
              dates: dates as boolean,
              owners: owners as boolean,
              progress: progress as boolean,
            };
          }
        }
      }
      if (boardId !== undefined && withRows !== undefined) {
        from = { boardId: boardId as string, withRows: withRows as boolean };
        if (reset !== undefined) from.reset = reset;
      }
    }
  }
  if (e.messages.length > 0 || opId === undefined || name === undefined) {
    return { ok: false, errors: e.messages };
  }
  return { ok: true, value: { opId: opId as string, name: name as string, from } };
}
