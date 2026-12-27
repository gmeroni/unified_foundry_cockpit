/**
 * Timelines: the planning and Gantt module's domain and wire types. Every layer
 * of the module (db/timelines*.ts, app/api/timelines, src/features/timelines/engine,
 * src/features/timelines/state, src/features/timelines) speaks these shapes and no other.
 *
 * OUTSIDE AppState. Nothing here is part of the cockpit snapshot: a board is
 * read and written row by row through /api/timelines (db/migrations/
 * 0011_timelines.sql has the argument). So these types never appear in
 * src/domain/types.ts, src/state/slices or db/wire.ts.
 *
 * ONE ROW TYPE FOR THREE LEVELS. `TlRow.level` 1 is a group (a phase), 2 an
 * item, 3 a sub-item, exactly as the planning tool this replaces stores a plan.
 * A row with children is a CONTAINER: its dates, %, effort and auto status are
 * derived from its leaf descendants by src/features/timelines/engine/derive.ts, and the
 * stored values are ignored. `statusOverride` is the one container field a
 * person sets.
 *
 * CAMELCASE HERE, snake_case in the database. db/timelines.ts is the only place
 * that maps one to the other.
 *
 * MAN-DAYS ARE INTEGER TENTHS (`effortTenths` 5 is 0.5 MD), as in the store.
 * The views divide by ten for display; nothing does arithmetic on floats.
 */

import type { PlanTaskStatus } from './plan';

/** 'YYYY-MM-DD'. Plan dates carry no time and no zone. */
export type IsoDate = string;

/** ISO 8601 instant, app-written. */
export type IsoInstant = string;

/** The cockpit's own vocabulary: To start, In progress, Completed, On hold. */
export type TlStatus = PlanTaskStatus;

export const TL_STATUSES: readonly TlStatus[] = ['not-started', 'in-progress', 'done', 'on-hold'];

export const TL_STATUS_LABEL: Readonly<Record<TlStatus, string>> = {
  'not-started': 'To start',
  'in-progress': 'In progress',
  done: 'Completed',
  'on-hold': 'On hold',
};

export type TlLevel = 1 | 2 | 3;

export type TlDepType = 'FS' | 'SS' | 'FF' | 'SF';

export const TL_DEP_TYPES: readonly TlDepType[] = ['FS', 'SS', 'FF', 'SF'];

/**
 * How one link reacts when its predecessor moves.
 *   flexible  the successor moves only when the link breaks
 *   strict    the successor keeps the gap: it moves by the same delta
 */
export type TlDepStrictness = 'flexible' | 'strict';

/**
 * Board scheduling mode (UI: "Scheduling" and "New dependencies are").
 *   none      "Record only": links are recorded and violations flagged, nothing
 *             moves (imported boards start here)
 *   flexible  "Automatic"; new links default to flexible
 *   strict    "Automatic"; new links default to strict
 * A link's own strictness (null = follow the board) overrides the default.
 */
export type TlDependencyMode = 'none' | 'flexible' | 'strict';

/** Bit 0 = Monday ... bit 6 = Sunday. 31 = Monday to Friday. */
export type WorkingDaysMask = number;

export const MON_TO_FRI: WorkingDaysMask = 31;

/** The effort scale, in tenths: 0, 0.5, then whole man-days 1..30. */
export const EFFORT_TENTHS_SCALE: readonly number[] = [
  0,
  5,
  ...Array.from({ length: 30 }, (_, i) => (i + 1) * 10),
];

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

/**
 * UF KEY CONTACTS: the person who owns each kind of work on a board. A fixed
 * set, in this order everywhere it is shown (settings, header, Home, Portfolio).
 * One person per role; one person may fill several roles. They replace the
 * board "Lead" (tl_board.lead_id, kept in the table but no longer read: see
 * db/migrations/0017_board_key_contacts.sql). Adding a role is one column plus
 * one entry here.
 */
export type TlKeyContactField = 'functionalContactId' | 'backendContactId' | 'frontendContactId';

export const TL_KEY_CONTACT_ROLES: readonly { field: TlKeyContactField; label: string }[] = [
  { field: 'functionalContactId', label: 'Functional' },
  { field: 'backendContactId', label: 'Backend' },
  { field: 'frontendContactId', label: 'Frontend' },
];

/** A board's filled key contacts in role order, with the role label. */
export function keyContactsOf(
  board: Readonly<Record<TlKeyContactField, string | null>>,
): { field: TlKeyContactField; label: string; personId: string }[] {
  const out: { field: TlKeyContactField; label: string; personId: string }[] = [];
  for (const r of TL_KEY_CONTACT_ROLES) {
    const personId = board[r.field];
    if (personId !== null) out.push({ ...r, personId });
  }
  return out;
}

export interface TlBoard {
  id: string;
  name: string;
  functionalContactId: string | null;
  backendContactId: string | null;
  frontendContactId: string | null;
  plannedMdTenths: number | null;
  budgetGroupId: string | null;
  dependencyMode: TlDependencyMode;
  workingDays: WorkingDaysMask;
  adoFeatureId: number | null;
  adoAreaPath: string | null;
  position: number;
  rev: number;
  legacyId: string | null;
  archivedAt: IsoInstant | null;
  deletedAt: IsoInstant | null;
  createdAt: IsoInstant;
  updatedAt: IsoInstant;
}

export interface TlRow {
  id: string;
  boardId: string;
  /** null exactly when `level` is 1. */
  parentId: string | null;
  level: TlLevel;
  /** Order among siblings; spaced by 1000 so an insert rarely renumbers. */
  position: number;
  /** The board's stable row number "#n": unique among live rows, kept on move. */
  num: number;
  name: string;
  /** A group colour token name (level 1 only), e.g. 'tl-group-3'. */
  color: string | null;
  ownerId: string | null;
  coOwnerId: string | null;
  status: TlStatus;
  statusOverride: TlStatus | null;
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  effortTenths: number | null;
  milestone: boolean;
  tags: string[];
  adoId: number | null;
  /** The source tool's raw DevOps snapshot, kept unparsed for a later sync. */
  adoSnapshot: string | null;
  legacyId: string | null;
  /** The board `rev` of the batch that last changed this row. */
  updatedRev: number;
  deletedAt: IsoInstant | null;
}

export interface TlDependency {
  id: string;
  boardId: string;
  predId: string;
  succId: string;
  type: TlDepType;
  /** Working days; may be negative. */
  lagDays: number;
  /** null = follow the board's mode (see effectiveStrictness). */
  strictness: TlDepStrictness | null;
  updatedRev: number;
}

export interface TlPerson {
  id: string;
  name: string;
  fullName: string | null;
  areaId: string | null;
  role: string | null;
  kind: 'member' | 'vendor';
  /** A decorative colour token; NEVER an identity (several people share one). */
  color: string | null;
  active: boolean;
}

export interface TlArea {
  id: string;
  name: string;
  position: number;
}

export interface TlBudgetGroup {
  id: string;
  name: string;
  plannedMdTenths: number | null;
}

export interface TlBaselineMeta {
  id: string;
  boardId: string;
  name: string;
  createdAt: IsoInstant;
}

export interface TlBaselineRow {
  rowId: string;
  start: IsoDate | null;
  end: IsoDate | null;
  effortTenths: number | null;
  status: TlStatus;
  pct: number;
}

export interface TlQuotationLink {
  projectId: string;
  position: number;
  linkedAt: IsoInstant;
}

export interface TlWorkspaceSettings {
  timezone: string;
  adoBaseUrl: string | null;
  /**
   * The Azure DevOps Iteration Path with tokens {yyyy}, {pp} and {sprint}
   * (src/features/timelines/engine/sprint.ts iterationPath). Null: no path is shown.
   */
  adoIterationPattern: string | null;
}

// ---------------------------------------------------------------------------
// Ops: the only way anything changes. A batch is applied atomically.
// ---------------------------------------------------------------------------

/** `{from, to}` per field: the server conflicts only when current is neither. */
export type FieldPatch<T> = { [K in keyof T]?: { from: T[K]; to: T[K] } };

export interface TlBoardEditable {
  name: string;
  functionalContactId: string | null;
  backendContactId: string | null;
  frontendContactId: string | null;
  plannedMdTenths: number | null;
  budgetGroupId: string | null;
  dependencyMode: TlDependencyMode;
  workingDays: WorkingDaysMask;
  adoFeatureId: number | null;
  adoAreaPath: string | null;
  position: number;
}

export interface TlRowEditable {
  name: string;
  color: string | null;
  ownerId: string | null;
  coOwnerId: string | null;
  status: TlStatus;
  statusOverride: TlStatus | null;
  start: IsoDate | null;
  end: IsoDate | null;
  pct: number;
  effortTenths: number | null;
  milestone: boolean;
  tags: string[];
  adoId: number | null;
}

/** Where a row sits. A move carries both sides so it can be undone and checked. */
export interface TlPlacement {
  parentId: string | null;
  level: TlLevel;
  position: number;
}

export interface TlRowCreate extends Partial<TlRowEditable>, TlPlacement {
  /** Client-chosen nanoid, so an optimistic row keeps its id. */
  id: string;
  /** Omit to let the server assign the lowest free number. */
  num?: number;
}

export type TlBoardOp =
  | { kind: 'board.update'; fields: FieldPatch<TlBoardEditable> }
  | { kind: 'board.archive' }
  | { kind: 'board.restore' }
  | { kind: 'board.delete' }
  | { kind: 'row.create'; row: TlRowCreate }
  | { kind: 'row.update'; id: string; fields: FieldPatch<TlRowEditable> }
  /** Moves the row AND its subtree; descendants' levels shift with it. */
  | { kind: 'row.move'; id: string; from: TlPlacement; to: TlPlacement }
  /** Soft-deletes the row and its subtree, and removes their dependencies. */
  | { kind: 'row.delete'; id: string }
  | { kind: 'row.restore'; id: string }
  | {
      kind: 'dep.create';
      dep: {
        id: string;
        predId: string;
        succId: string;
        type: TlDepType;
        lagDays: number;
        strictness: TlDepStrictness | null;
      };
    }
  | {
      kind: 'dep.update';
      id: string;
      fields: FieldPatch<{
        type: TlDepType;
        lagDays: number;
        strictness: TlDepStrictness | null;
      }>;
    }
  | { kind: 'dep.delete'; id: string }
  | { kind: 'baseline.create'; id: string; name: string }
  | { kind: 'baseline.delete'; id: string }
  /** Needs cockpit read as well as Timelines write. */
  | { kind: 'link.add'; projectId: string }
  | { kind: 'link.remove'; projectId: string };

export interface TlPersonEditable {
  name: string;
  fullName: string | null;
  areaId: string | null;
  role: string | null;
  kind: 'member' | 'vendor';
  color: string | null;
  active: boolean;
}

export type TlWorkspaceOp =
  | { kind: 'person.create'; person: { id: string } & Partial<TlPersonEditable> & { name: string } }
  | { kind: 'person.update'; id: string; fields: FieldPatch<TlPersonEditable> }
  /** Every reference to the person moves to `reassignTo` (or is cleared). */
  | { kind: 'person.delete'; id: string; reassignTo: string | null }
  | { kind: 'area.create'; area: { id: string; name: string; position: number } }
  | { kind: 'area.update'; id: string; fields: FieldPatch<{ name: string; position: number }> }
  | { kind: 'area.delete'; id: string }
  | {
      kind: 'budgetGroup.create';
      group: { id: string; name: string; plannedMdTenths: number | null };
    }
  | {
      kind: 'budgetGroup.update';
      id: string;
      fields: FieldPatch<{ name: string; plannedMdTenths: number | null }>;
    }
  | { kind: 'budgetGroup.delete'; id: string }
  /** Admin only. */
  | { kind: 'settings.update'; fields: FieldPatch<TlWorkspaceSettings> };

export interface TlOpBatch<Op> {
  /** Client-chosen id; a retried batch with the same id is answered, not re-applied. */
  opId: string;
  /** The rev the client last saw. A delete of a row changed after it conflicts. */
  baseRev: number;
  ops: Op[];
}

export interface TlOpConflict {
  opIndex: number;
  /** The field that clashed, or null for a whole-op conflict (edit vs delete). */
  field: string | null;
  /** The server's current value (or entity), which the client adopts. */
  server: unknown;
  reason: 'changed' | 'deleted';
}

export interface TlOpRejection {
  opIndex: number;
  /** One plain sentence, shown to the person as is. */
  reason: string;
}

export interface TlOpResult {
  /** The rev after this batch (unchanged when nothing applied). */
  rev: number;
  applied: number[];
  conflicts: TlOpConflict[];
  rejected: TlOpRejection[];
  /** Server-assigned numbers for created rows. */
  assigned: { opIndex: number; rowId: string; num: number }[];
  /** True when this answer is the stored result of an earlier identical opId. */
  replayed: boolean;
}

// ---------------------------------------------------------------------------
// Change feed
// ---------------------------------------------------------------------------

export type TlEntity =
  | 'board'
  | 'row'
  | 'dependency'
  | 'baseline'
  | 'link'
  | 'person'
  | 'area'
  | 'budgetGroup'
  | 'settings';

export interface TlChange {
  rev: number;
  seq: number;
  at: IsoInstant;
  /** The opId of the batch, so a client can skip its own echoes. */
  opId: string;
  /** Opaque per-person id (an HMAC of the app_user sub, never the sub); only for grouping. */
  actor: string | null;
  entity: TlEntity;
  entityId: string;
  op: 'create' | 'update' | 'delete' | 'restore' | 'move';
  /** For the activity log: field -> {from, to}. */
  fields: Record<string, { from: unknown; to: unknown }>;
  /** The entity as it now stands (null after a delete). Clients replace with it. */
  after: unknown;
  /** Set only on changes made by a time machine restore: when the version restored was taken. */
  restoredTo?: IsoInstant;
}

export interface TlChangesResponse {
  rev: number;
  changes: TlChange[];
  /** True when `since` is older than the retained feed: refetch the whole board. */
  reset: boolean;
  /**
   * Board feed only, and only when the caller sent its `tab` (RQ-0022): the
   * other PEOPLE on this board in the last 30 s. Absent on the workspace feed.
   */
  presence?: TlPresence[];
  /**
   * Board feed only (RQ-0022): true when the server will HOLD the next request
   * that asks to wait, because another tab is on this board and live sync is on.
   * Absent or false: keep the 15 s check.
   */
  live?: boolean;
}

/** Another person on a board (RQ-0022). The activity log's name, never an address. */
export interface TlPresence {
  name: string;
  /** The rows (tasks) they have selected, one per open tab, sorted; empty when none. */
  rowIds: string[];
}

// ---------------------------------------------------------------------------
// Time machine: board versions (db/timelinesVersions.ts)
// ---------------------------------------------------------------------------

/** 'session': taken as an editing session began. 'restore': taken just before a restore. */
export type TlVersionReason = 'session' | 'restore';

/** The board fields a version keeps and a restore puts back (not the list position). */
export type TlVersionBoard = Omit<TlBoardEditable, 'position'>;

/** What a version holds: the board's editable state, live rows only. */
export interface TlVersionPayload {
  board: TlVersionBoard;
  rows: TlRow[];
  deps: TlDependency[];
  links: TlQuotationLink[];
}

/** One line of the time machine's list. No payload: that stays on the server. */
export interface TlBoardVersionMeta {
  id: string;
  boardId: string;
  /** The board rev the version holds. */
  rev: number;
  takenAt: IsoInstant;
  /** Who started the editing session (or the restore) that followed; app_user sub. */
  actor: string | null;
  actorName: string | null;
  reason: TlVersionReason;
  rowCount: number;
  /**
   * On a `restore` version: the id and `takenAt` of the version that restore put the board back to,
   * where known. `restoredToId` is null when the restore predates the id stamp and its time matches
   * no listed version; `restoredToAt` is null when the restore carries no target at all. Both null
   * on `session` versions.
   */
  restoredToId: string | null;
  restoredToAt: IsoInstant | null;
}

/** A row as the summary names it. */
export interface TlVersionRowRef {
  id: string;
  num: number;
  name: string;
}

/**
 * What restoring a version would do to the live board, read as "restoring
 * brings back `added`, removes `removed`, changes `changed`".
 */
export interface TlVersionSummary {
  version: TlBoardVersionMeta;
  rows: { added: TlVersionRowRef[]; removed: TlVersionRowRef[]; changed: TlVersionRowRef[] };
  deps: { added: number; removed: number; changed: number };
  links: { added: string[]; removed: string[] };
  /** Names of the board fields that differ (keys of TlVersionBoard). */
  boardFields: string[];
  /** The version's own row dates, one per row it holds: what the Gantt draws as ghost bars. */
  rowDates: TlBaselineRow[];
}

/** One part of a restore the applier refused, with its sentence. */
export interface TlRestoreRefusal {
  /** What it was about, e.g. 'Row #12 "Design"' or 'Backend contact'. */
  what: string;
  reason: string;
}

export interface TlRestoreResult {
  rev: number;
  /** How many of the restore's ops applied. */
  applied: number;
  refused: TlRestoreRefusal[];
  /** The version taken just before this restore: restoring it undoes the restore. Null when nothing changed. */
  undoVersionId: string | null;
  replayed: boolean;
}

export interface TlActivityEntry extends TlChange {
  /** Resolved from app_user at read time; 'Former user' when the row is gone. */
  actorName: string | null;
}

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------

export interface TlBoardPayload {
  board: TlBoard;
  rows: TlRow[];
  deps: TlDependency[];
  baselines: TlBaselineMeta[];
  links: TlQuotationLink[];
  rev: number;
}

export interface TlWorkspacePayload {
  people: TlPerson[];
  areas: TlArea[];
  budgetGroups: TlBudgetGroup[];
  settings: TlWorkspaceSettings;
  wrev: number;
}

/** One line of the home list, derived server-side with the engine's rules. */
export interface TlBoardSummary {
  id: string;
  name: string;
  functionalContactId: string | null;
  backendContactId: string | null;
  frontendContactId: string | null;
  position: number;
  start: IsoDate | null;
  end: IsoDate | null;
  /** Plain average of leaf %, 0..100. */
  pct: number;
  /** The board-level status: 'late' when any leaf is late. */
  status: TlStatus | 'late' | null;
  leafCount: number;
  doneCount: number;
  overdueCount: number;
  dueIn14Count: number;
  /** Sum of leaf effort in tenths (every status); null when no leaf has an estimate. */
  effortTenths: number | null;
  /** Leaves with no effort at all (a 0 is an estimate). */
  missingEffortCount: number;
  archived: boolean;
  /** Ids only; names are served to cockpit readers by /quotations. */
  quotationIds: string[];
  rev: number;
}

/** What the signed-in person may do here; the server decides, the UI obeys. */
export interface TlAccess {
  level: 'read' | 'write';
  /** Cockpit role is at least viewer: may see quotations and burn. */
  cockpit: boolean;
  /** Admin: workspace settings. */
  admin: boolean;
  /** Planning settings edit: people, areas and budget groups (src/domain/pages.ts). */
  settings: boolean;
  /** The app_user sub, for view-preference keys. */
  sub: string;
}

/** A quotation as the Timelines picker shows it (cockpit readers only). */
export interface TlQuotation {
  id: string;
  name: string;
  archived: boolean;
  descoped: boolean;
  /** The Work Order code for the current quarter, or null (pipeline). */
  woCurrentQuarter: string | null;
  quotedMd: number | null;
  linkedBoardIds: string[];
}

/** /api/timelines/boards/:id/commercial (cockpit readers only). */
export interface TlCommercial {
  quotations: (TlQuotation & {
    quotedEur: number | null;
    woByQuarter: Record<string, string>;
    missing: boolean;
  })[];
  group: { nameKeys: string[]; otherBoardIds: string[]; otherProjectIds: string[] };
  burn: {
    asOf: IsoDate | null;
    quotedMd: number | null;
    backlogMd: number;
    burnedMd: number;
    inFlightMd: number;
    headroomMd: number | null;
    rateMdPerWeek: number | null;
    rateSource: 'closed-dates' | 'import-history' | 'none';
    remainingMd: number;
    forecastFinish: IsoDate | null;
    planEnd: IsoDate | null;
    slipWeeks: number | null;
    actual: { week: IsoDate; md: number }[];
    planned: { week: IsoDate; md: number }[];
    plannedToDateMd: number | null;
  } | null;
  plan: {
    plannedMd: number;
    earnedMd: number;
    missingEstimates: number;
    boardPlannedMd: number | null;
    leftMd: number | null;
    overMd: number | null;
  };
  /** rowId -> the DevOps work item its ado id names, from the latest extract. */
  devops: Record<
    string,
    { state: string; effortMd: number | null; closedDate: IsoDate | null; done: boolean }
  >;
}

/** What a duplicate clears on the copy; every flag off is today's plain copy. */
export interface BoardCopyReset {
  dates: boolean;
  owners: boolean;
  progress: boolean;
}
