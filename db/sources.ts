// Imported planning sources: what the `/api/plans` route validates, stores and
// reads back. The table is `source_import` and its argument is
// db/migrations/0008_plans.sql; the types are src/domain/plan.ts.
//
// THIS IS NOT THE SNAPSHOT. `source_import` is outside CLEAR_ORDER, so nothing
// here goes through db/snapshot.ts and nothing in db/snapshot.ts touches it:
// autosave does not re-send a file, Data -> Import and Reset do not erase one,
// and a stale tab cannot.
//
// THE UPLOAD IS ALREADY PARSED. The planning tool's HTML and the DevOps CSV are
// read by src/importers/parse*.ts in the browser, and what arrives here is the
// `PlanExport` / `DevopsExport` they produced. This file never sees a raw file,
// which is why it can afford to be strict about shape.
//
// WHAT THE VALIDATOR IS AND IS NOT, the split db/wire.ts draws for the snapshot:
//
//   * HERE: shape and type. Every field the contract declares is present and of
//     its type, enums are members, numbers are finite, dates are `YYYY-MM-DD`.
//   * NOT HERE: meaning. That two tasks do not depend on each other in a cycle,
//     that a story's parent exists, that an effort is plausible -- the engine
//     reads the payload defensively (src/engine) and the import UI reports what
//     it finds. A payload that is well-shaped and odd is STORED, because the
//     alternative is refusing an export for something the user cannot fix.
//
// EVERY ERROR MESSAGE NAMES A PATH AND A REQUIREMENT, NEVER A VALUE, as
// db/wire.ts does and for its reason: the message goes back over the network in
// a 400, and one that quoted the file would reflect it.
//
// THE HASH IS OVER THE PAYLOAD, CANONICALISED. `payload_hash` is UNIQUE, so the
// same export uploaded twice is a conflict answered `{ duplicate: true }` and not
// a second row -- which would otherwise put a second point on the burn-history
// chart for no new information. Canonical means object keys sorted at every
// depth, so two serialisations of the same parse hash alike; array order is
// kept, because it is the data's own (task order IS meaning in a plan). The file
// NAME is not hashed: the same export saved under another name is a duplicate.
//
// `imported_at` IS TEXT, WRITTEN BY THE APP (`insertSourceImport`'s `importedAt`),
// and never a `timestamptz` or `now()` -- the argument is in the migration's
// header, and it is the db/pg.ts `keepDateText` incident.
//
// PORTABLE UNDER BARE NODE (db/portability.test.ts): no `@/` aliases, no enums,
// no parameter properties.

import { createHash, randomUUID } from 'node:crypto';
import type { Queryable } from './pg.ts';
import type { DbSourceImport } from './rows.generated.ts';
import type {
  DevopsExport,
  PlanExport,
  PlanSources,
  PlanSourceUpload,
  SourceImport,
  SourceKind,
} from '../src/domain/plan.ts';
import { hasEmail, stripEmails } from '../src/importers/privacy.ts';

/** How many messages a 400 carries; the same ceiling as db/wire.ts. */
export const MAX_UPLOAD_ERRORS = 20;

/** The longest `sourceLabel` accepted: a file name, not an essay. */
export const SOURCE_LABEL_MAX_LENGTH = 200;

/** How many imports of each kind `readPlanSources` returns in its history. */
export const HISTORY_LIMIT = 26;

export type UploadParseResult =
  | { readonly ok: true; readonly upload: PlanSourceUpload }
  | { readonly ok: false; readonly errors: readonly string[] };

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isString = (value: unknown): value is string => typeof value === 'string';

/** A finite number: JSON cannot spell NaN, but `1e999` parses to Infinity. */
const isFinite_ = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** `YYYY-MM-DD`, and a real calendar day: 2026-02-30 is refused. */
function isIsoDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const isNullableDate = (value: unknown): boolean => value === null || isIsoDate(value);

const TASK_STATUSES: readonly unknown[] = ['not-started', 'in-progress', 'done', 'on-hold'];

interface Errors {
  push(message: string): void;
  readonly messages: string[];
}

function collector(): Errors {
  const messages: string[] = [];
  return {
    messages,
    push: (message: string) => {
      if (messages.length < MAX_UPLOAD_ERRORS) messages.push(message);
    },
  };
}

function checkTask(task: unknown, at: string, e: Errors): void {
  if (!isRecord(task)) {
    e.push(`${at} must be an object`);
    return;
  }
  if (!isString(task.id)) e.push(`${at}.id must be a string`);
  if (task.level !== 1 && task.level !== 2 && task.level !== 3) {
    e.push(`${at}.level must be 1, 2 or 3`);
  }
  if (!isString(task.name)) e.push(`${at}.name must be a string`);
  if (!isString(task.owner)) e.push(`${at}.owner must be a string`);
  if (!isNullableDate(task.start)) e.push(`${at}.start must be null or a date YYYY-MM-DD`);
  if (!isNullableDate(task.end)) e.push(`${at}.end must be null or a date YYYY-MM-DD`);
  if (!TASK_STATUSES.includes(task.status)) e.push(`${at}.status is not a known status`);
  if (!isFinite_(task.pct) || task.pct < 0 || task.pct > 100) {
    e.push(`${at}.pct must be a number in [0, 100]`);
  }
  if (typeof task.leaf !== 'boolean') e.push(`${at}.leaf must be a boolean`);
  if (!Array.isArray(task.deps) || !task.deps.every(isString)) {
    e.push(`${at}.deps must be an array of strings`);
  }
}

function checkPlanProject(project: unknown, at: string, e: Errors): void {
  if (!isRecord(project)) {
    e.push(`${at} must be an object`);
    return;
  }
  // A plan's id is what a `PlanLink` points at (plan_link.plan_id is trimmed and
  // non-empty), so an unlinkable plan is refused here rather than listed.
  if (!isString(project.id) || project.id === '' || project.id !== project.id.trim()) {
    e.push(`${at}.id must be a non-empty string with no surrounding whitespace`);
  }
  if (!isString(project.name)) e.push(`${at}.name must be a string`);
  if (!isString(project.lead)) e.push(`${at}.lead must be a string`);
  if (typeof project.closed !== 'boolean') e.push(`${at}.closed must be a boolean`);
  if (!Array.isArray(project.tasks)) {
    e.push(`${at}.tasks must be an array`);
    return;
  }
  project.tasks.forEach((t: unknown, i: number) => checkTask(t, `${at}.tasks[${i}]`, e));
}

function checkPlanExport(p: Record<string, unknown>, at: string, e: Errors): void {
  if (!(p.savedAt === null || isString(p.savedAt))) {
    e.push(`${at}.savedAt must be null or a string`);
  }
  if (!(p.rev === null || isFinite_(p.rev))) e.push(`${at}.rev must be null or a number`);
  if (!Array.isArray(p.projects)) {
    e.push(`${at}.projects must be an array`);
    return;
  }
  p.projects.forEach((pr: unknown, i: number) => checkPlanProject(pr, `${at}.projects[${i}]`, e));
}

function checkDevopsItem(item: unknown, at: string, e: Errors): void {
  if (!isRecord(item)) {
    e.push(`${at} must be an object`);
    return;
  }
  if (!isString(item.id)) e.push(`${at}.id must be a string`);
  if (!isString(item.type)) e.push(`${at}.type must be a string`);
  if (!isString(item.title)) e.push(`${at}.title must be a string`);
  if (!(item.effort === null || isFinite_(item.effort))) {
    e.push(`${at}.effort must be null or a finite number`);
  }
  if (!isString(item.state)) e.push(`${at}.state must be a string`);
  if (!(item.parent === null || isString(item.parent)))
    e.push(`${at}.parent must be null or a string`);
  if (!Array.isArray(item.tags) || !item.tags.every(isString)) {
    e.push(`${at}.tags must be an array of strings`);
  }
  if (!isNullableDate(item.closedDate))
    e.push(`${at}.closedDate must be null or a date YYYY-MM-DD`);
  if (!isNullableDate(item.activatedDate)) {
    e.push(`${at}.activatedDate must be null or a date YYYY-MM-DD`);
  }
}

function checkDevopsExport(p: Record<string, unknown>, at: string, e: Errors): void {
  if (!Array.isArray(p.columns) || !p.columns.every(isString)) {
    e.push(`${at}.columns must be an array of strings`);
  }
  if (!Array.isArray(p.items)) {
    e.push(`${at}.items must be an array`);
    return;
  }
  p.items.forEach((it: unknown, i: number) => checkDevopsItem(it, `${at}.items[${i}]`, e));
}

/**
 * A parsed JSON body -> a `PlanSourceUpload`, or the reasons it is not one.
 *
 * Takes the PARSED body, not text: the route reads and caps the bytes, and
 * "this is not JSON" is its message to give (it is the same sentence
 * db/wire.ts uses). The one cast is at the end and is earned, exactly as in
 * `parseSnapshot`: every field the types declare has been checked above.
 *
 * WHAT IS STORED IS REBUILT, NOT PASSED THROUGH. The checks above prove the
 * declared fields are there; they say nothing about the ones that are not
 * declared. The browser's parsers already whitelist, but the store must not
 * depend on every client running the current parser: an old tab, a script or
 * a hand-made body could carry the export's owner names or e-mail addresses
 * in an extra key. So the upload is copied field by field, and a task's
 * `owner` and a plan's `lead` are stored as '' whatever arrives -- the
 * importer dropped people (the plan importer is gone; old rows stay) and so does the store.
 */
export function parsePlanSourceUpload(body: unknown): UploadParseResult {
  if (!isRecord(body)) return { ok: false, errors: ['body is not a JSON object'] };
  const e = collector();

  const kind = body.kind;
  if (kind !== 'plan' && kind !== 'devops') e.push("kind must be 'plan' or 'devops'");

  const label = body.sourceLabel;
  if (!isString(label) || label.trim() === '' || label.length > SOURCE_LABEL_MAX_LENGTH) {
    e.push(
      `sourceLabel must be a non-empty string of at most ${SOURCE_LABEL_MAX_LENGTH} characters`,
    );
  }

  const payload = body.payload;
  if (!isRecord(payload)) {
    e.push('payload must be an object');
  } else if (kind === 'plan' || kind === 'devops') {
    if (payload.kind !== kind) e.push('payload.kind must equal kind');
    else if (kind === 'plan') checkPlanExport(payload, 'payload', e);
    else checkDevopsExport(payload, 'payload', e);
  }

  if (e.messages.length > 0) return { ok: false, errors: e.messages };
  return { ok: true, upload: whitelistUpload(body as unknown as PlanSourceUpload) };
}

function whitelistUpload(upload: PlanSourceUpload): PlanSourceUpload {
  const { payload } = upload;
  if (payload.kind === 'plan') {
    return {
      kind: 'plan',
      sourceLabel: upload.sourceLabel,
      payload: {
        kind: 'plan',
        savedAt: payload.savedAt,
        rev: payload.rev,
        projects: payload.projects.map((p) => ({
          id: p.id,
          name: stripEmails(p.name).text,
          lead: '',
          closed: p.closed,
          tasks: p.tasks.map((t) => ({
            id: t.id,
            level: t.level,
            name: stripEmails(t.name).text,
            owner: '',
            start: t.start,
            end: t.end,
            status: t.status,
            pct: t.pct,
            leaf: t.leaf,
            deps: [...t.deps],
          })),
        })),
      },
    };
  }
  return {
    kind: 'devops',
    sourceLabel: upload.sourceLabel,
    payload: {
      kind: 'devops',
      columns: [...payload.columns],
      items: payload.items.map((i) => ({
        id: i.id,
        type: i.type,
        title: stripEmails(i.title).text,
        effort: i.effort,
        state: i.state,
        parent: i.parent,
        tags: i.tags.filter((t) => !hasEmail(t)),
        closedDate: i.closedDate,
        activatedDate: i.activatedDate,
      })),
    },
  };
}

// ---------------------------------------------------------------------------
// Hash
// ---------------------------------------------------------------------------

/**
 * JSON with object keys sorted at every depth. `undefined` members are dropped,
 * as `JSON.stringify` does, so a payload and its own round trip hash alike.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v ?? null)).join(',')}]`;
  if (isRecord(value)) {
    const parts: string[] = [];
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) continue;
      parts.push(`${JSON.stringify(key)}:${canonicalJson(value[key])}`);
    }
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** sha256, hex, of the payload's canonical JSON. */
export function hashPayload(payload: PlanExport | DevopsExport): string {
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export interface InsertSourceOptions {
  /** The uploader's `app_user.sub`. Null when unknown. */
  importedBy: string | null;
  /** ISO timestamp. Injected so a test can pin it; the route passes `new Date().toISOString()`. */
  importedAt?: string;
  /** Injected for the same reason. */
  id?: string;
}

export type InsertSourceResult =
  | { readonly duplicate: true }
  | { readonly duplicate: false; readonly import: SourceImport };

/**
 * Append one import, or report that the same payload is already stored.
 *
 * `ON CONFLICT (payload_hash) DO NOTHING ... RETURNING` is ONE statement, so
 * two uploads of the same file racing each other cannot both insert and cannot
 * turn the loser into a 500 -- a read-then-insert would. No row back means the
 * hash was already there.
 *
 * A DUPLICATE IS NOT IGNORED: ITS DATE MOVES TO NOW. The same content uploaded
 * again is a newer observation of the same state -- an extract re-exported a
 * week later with nothing closed, or a return to an earlier export. Left at its
 * old date, it would not be the latest: the newer, different import would keep
 * driving the page, and every forecast would stay dated at the old import. So
 * the stored row takes the new timestamp, label and uploader (never an older
 * one), and the answer is still 'duplicate': no second row, nothing new to
 * store. The import history loses that payload's earlier date, which is right:
 * the rate fallback reads "this much was burned by then", and it still was.
 */
export async function insertSourceImport(
  db: Queryable,
  upload: PlanSourceUpload,
  options: InsertSourceOptions,
): Promise<InsertSourceResult> {
  const id = options.id ?? randomUUID();
  const importedAt = options.importedAt ?? new Date().toISOString();
  const rows = await db.query<{ id: string }>(
    `INSERT INTO source_import
       (id, kind, imported_at, imported_by, source_label, payload_hash, payload)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     ON CONFLICT (payload_hash) DO NOTHING
     RETURNING id`,
    [
      id,
      upload.kind,
      importedAt,
      options.importedBy,
      upload.sourceLabel,
      hashPayload(upload.payload),
      JSON.stringify(upload.payload),
    ],
  );
  if (rows.length === 0) {
    await db.query(
      `UPDATE source_import
          SET imported_at = $1, imported_by = $2, source_label = $3
        WHERE payload_hash = $4 AND imported_at < $1`,
      [importedAt, options.importedBy, upload.sourceLabel, hashPayload(upload.payload)],
    );
    return { duplicate: true };
  }
  return {
    duplicate: false,
    import: {
      id,
      kind: upload.kind,
      importedAt,
      importedBy: options.importedBy,
      sourceLabel: upload.sourceLabel,
      payload: upload.payload,
    } as SourceImport,
  };
}

/**
 * The payload as a parsed object. Both drivers parse `jsonb` already; a string
 * means one of them did not, and is parsed here rather than handed on as text.
 */
function payloadOf(raw: unknown): unknown {
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

function toSourceImport(row: DbSourceImport): SourceImport {
  return {
    id: row.id,
    kind: row.kind as SourceKind,
    importedAt: row.imported_at,
    importedBy: row.imported_by,
    sourceLabel: row.source_label,
    payload: payloadOf(row.payload),
  } as SourceImport;
}

/**
 * The latest import of each kind, and up to HISTORY_LIMIT of each newest first.
 *
 * ONE statement: a window numbers each kind's rows newest-first and the outer
 * query keeps the first 26. Newest is `imported_at DESC`, then `id DESC` so two
 * imports in the same millisecond still have one order. The latest is the head
 * of its history -- stated once here so the route and the view do not each
 * re-derive it.
 *
 * Only the payloads of what is returned leave the database; older rows stay put.
 */
export async function readPlanSources(db: Queryable): Promise<PlanSources> {
  const rows = await db.query<DbSourceImport>(
    `SELECT id, kind, imported_at, imported_by, source_label, payload_hash, payload
       FROM (
         SELECT s.*, row_number() OVER (
                  PARTITION BY kind ORDER BY imported_at DESC, id DESC
                ) AS rn
           FROM source_import s
       ) ranked
      WHERE rn <= ${HISTORY_LIMIT}
      ORDER BY kind, imported_at DESC, id DESC`,
  );
  const plan: SourceImport<PlanExport>[] = [];
  const devops: SourceImport<DevopsExport>[] = [];
  for (const row of rows) {
    const item = toSourceImport(row);
    if (item.kind === 'plan') plan.push(item as SourceImport<PlanExport>);
    else devops.push(item as SourceImport<DevopsExport>);
  }
  return { plan: plan[0] ?? null, devops: devops[0] ?? null, history: { plan, devops } };
}
