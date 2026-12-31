/**
 * The Timelines client store's contract: the state a board view reads and the
 * commands it calls. src/features/timelines/state/* implements it; src/features/timelines/*
 * consumes it and nothing below it.
 *
 * COMMANDS, NOT OPS. A view never builds a TlBoardOp. It calls a command
 * ("set this row's end date") and the store applies the module's rules -- the
 * status/% coupling, the date rules, the dependency cascade for the board's
 * mode, num assignment, dependency clean-up -- turns the result into one op
 * batch, applies it optimistically, queues it, and records its inverse for undo.
 * That keeps every rule in one place, where it is tested once.
 *
 * ONE STORE PER OPEN BOARD (`BoardProvider`), plus one workspace store (people,
 * areas, budget groups, settings) shared by every board view in the tab.
 *
 * NOT THE COCKPIT STORE. Nothing here touches src/state/store.ts, its slices or
 * AppState; Timelines is outside the snapshot.
 */

import type {
  TlAccess,
  TlArea,
  TlBaselineMeta,
  TlBaselineRow,
  TlBoard,
  TlBoardEditable,
  TlBudgetGroup,
  TlDependency,
  TlDepStrictness,
  TlDepType,
  TlLevel,
  TlPerson,
  TlPersonEditable,
  TlPresence,
  TlQuotationLink,
  TlRow,
  TlRowEditable,
  TlWorkspaceSettings,
} from '@/domain/timelines';
import type {
  ColourMode,
  DateFormat,
  TlDerived,
  TlFilter,
  TlTree,
} from '@/features/timelines/engine';

/** Why a request failed, as src/features/plans/state/planSources.ts classifies it. */
export type TimelinesFailureCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not-found'
  | 'too-large'
  | 'invalid'
  | 'unavailable'
  | 'server'
  | 'network';

export interface TimelinesFailure {
  code: TimelinesFailureCode;
  status: number | null;
  message: string;
}

export type SaveState = 'saved' | 'saving' | 'offline' | 'error';

export type ViewMode = 'split' | 'table' | 'gantt';

export type TimeScale = 'day' | 'week' | 'month' | 'quarter' | 'year';

export type ColumnKey =
  | 'num'
  | 'name'
  | 'owner'
  | 'coOwner'
  | 'status'
  | 'start'
  | 'end'
  | 'duration'
  | 'daysLeft'
  | 'pct'
  | 'effort'
  | 'predecessors'
  | 'successors'
  | 'tags'
  | 'ado'
  | 'sprint'
  | 'devops';

export interface SortState {
  column: ColumnKey;
  direction: 'asc' | 'desc';
}

/** Per user, per board, in localStorage (`tl:{sub}:{boardId}`). Never shared. */
export interface ViewPrefs {
  view: ViewMode;
  scale: TimeScale;
  /** Multiplier on the scale's base px-per-day, 0.4..8. */
  zoom: number;
  /** Table pane width in px; null until the person moves the splitter (the view picks a default by viewport). */
  splitWidth: number | null;
  hiddenColumns: ColumnKey[];
  /**
   * The column catalogue version `hiddenColumns` was chosen against
   * (viewPrefs.ts COLUMNS_VERSION). A stored value from an older version gets
   * the columns added since then appended to `hiddenColumns` on read.
   */
  columnsVersion: number;
  /**
   * The person's column order (table/columnOrder.ts): every toggleable column, shown or
   * not, left to right. [] is catalogue order (a record from before ordering, or the
   * defaults). A column switched on is moved to the end of the shown ones.
   */
  columnOrder: ColumnKey[];
  columnWidths: Partial<Record<ColumnKey, number>>;
  collapsed: string[];
  filter: TlFilter;
  sort: SortState | null;
  showDependencies: boolean;
  showCritical: boolean;
  /** What a bar's hue (and the table's status icon) follows; 'status' by default (RQ-0006). */
  colourBy: ColourMode;
  baselineId: string | null;
  /** Horizontal scroll per `${view}:${scale}:${zoom}`, in px. Restored on return. */
  scroll: Partial<Record<string, number>>;
}

export type PortfolioMode = 'hierarchy' | 'tabular';

/** Per user, across boards. */
export interface UserPrefs {
  dateFormat: DateFormat;
  /** Board ids and group row ids collapsed in the portfolio timeline (the Levels buttons rewrite it whole). */
  portfolioCollapsed: string[];
  /** Portfolio layout (RQ-0019): the grouped Hierarchy, or one flat row per leaf task. */
  portfolioMode: PortfolioMode;
  /**
   * The Portfolio columns that are OFF (RQ-0020), in the same "list what is off" form as
   * `ViewPrefs.hiddenColumns`, so a column added later starts hidden. Only keys in
   * `PORTFOLIO_COLUMN_KEYS` are kept. The factory set hides all of them.
   */
  portfolioHiddenColumns: ColumnKey[];
  /**
   * The Portfolio band's order, as `ViewPrefs.columnOrder`. [] means the person never
   * arranged the band (or chose "Show default columns"): with every column off too, that
   * is the untouched factory set Tabular fills with Owner, Status, Start and End.
   */
  portfolioColumnOrder: ColumnKey[];
  /**
   * The column set the person last chose on any board: the starting set for a
   * board where they have no stored prefs. Null until they first pick one.
   */
  lastColumns: { hidden: ColumnKey[]; order: ColumnKey[]; version: number } | null;
  /** The time machine panel shows its detail pane beside the list (when the board keeps 960 px). */
  timeMachineExpanded: boolean;
  /**
   * The Portfolio's scale and zoom, as the board's (design §3.2). Null is Fit: the whole
   * span divided over the width, which is what the Portfolio always did and still does
   * until the person zooms. Fit writes null back.
   */
  portfolioScale: { scale: TimeScale; zoom: number } | null;
}

/** A version's row dates, as the Gantt's ghost bars read them. */
export interface TlVersionPreview {
  versionId: string;
  /** "Mon 15:10": the tooltip and the toolbar chip say "Version of {when}". */
  when: string;
  rows: ReadonlyMap<string, TlBaselineRow>;
}

export interface BoardState {
  status: 'loading' | 'ready' | 'error' | 'missing';
  failure: TimelinesFailure | null;
  access: TlAccess;
  boardId: string;
  board: TlBoard | null;
  /** Live rows only. */
  rows: ReadonlyMap<string, TlRow>;
  deps: ReadonlyMap<string, TlDependency>;
  baselines: readonly TlBaselineMeta[];
  /** Rows of the baseline currently shown, or null. */
  baselineRows: ReadonlyMap<string, TlBaselineRow> | null;
  /**
   * The version the time machine has picked, drawn as ghost bars before any baseline.
   * Never touches `baselineRows` or the person's baseline choice.
   */
  preview: TlVersionPreview | null;
  links: readonly TlQuotationLink[];
  rev: number;

  /** Recomputed after every change; views never derive themselves. */
  tree: TlTree;
  derived: ReadonlyMap<string, TlDerived>;
  /** Dependency ids whose link is violated. */
  violated: ReadonlySet<string>;
  /** Row ids on the critical path, or null when the toggle is off. */
  critical: ReadonlySet<string> | null;
  /** The ISO date "today" is, in the viewer's zone. */
  today: string;

  save: { state: SaveState; pending: number; lastSavedAt: string | null };

  selection: ReadonlySet<string>;
  anchorId: string | null;
  focusedId: string | null;
  /** True while a bar or row drag is in progress: polling pauses. */
  dragging: boolean;
  /** The other people on this board (RQ-0022), from the last change-feed answer. */
  presence: readonly TlPresence[];
  /** The last answer said the server will hold the next request: sync live, not every 15 s. */
  live: boolean;

  canUndo: boolean;
  canRedo: boolean;
  /** What an undo / a redo would undo or redo now ("Change status of “Design”"); null when unnamed or none. */
  undoLabel: string | null;
  redoLabel: string | null;
}

export type CommandResult = { ok: true } | { ok: false; reason: string };

export interface BoardCommands {
  load(): Promise<void>;
  /**
   * ADDED BY THE STATE LAYER. One poll of the change feed: applies remote changes
   * not produced by this tab, handles `reset` and a board deleted or archived
   * elsewhere. useBoardSync calls it; it does nothing while `dragging`.
   *
   * ONE REQUEST IN FLIGHT (RQ-0022): a call while one runs joins it. `wait`
   * asks the server to hold (only honoured while `live`). Resolves false when
   * the request failed, true otherwise (an answer, or a request this store
   * ended on purpose).
   */
  sync(opts?: { wait?: boolean }): Promise<boolean>;
  /** End a held change-feed request now (tab hidden, provider unmounting). */
  endLive(): void;
  /** ADDED BY THE STATE LAYER. Re-reads `access` (after a 403 or on demand). */
  refreshAccess(): Promise<void>;
  /** Re-reads the whole board (after `reset`, on focus after a long absence). */
  reload(): Promise<void>;

  // -- rows ----------------------------------------------------------------
  /**
   * Set one field. Applies the rules: % 100 -> Completed; Completed is not
   * forced back; To start or % 0 -> 0%; start past end shifts end keeping the
   * working-day duration; weekend dates refused; end before start refused;
   * date edits cascade per the board's dependency mode; container date/%
   * fields refused.
   */
  updateField<K extends keyof TlRowEditable>(
    rowId: string,
    field: K,
    value: TlRowEditable[K],
  ): CommandResult;
  /** Bar drag/resize/keyboard nudge: both dates at once, then the cascade. */
  setDates(rowId: string, start: string | null, end: string | null): CommandResult;
  /** Shift leaves by N working days (bulk). */
  shiftDates(rowIds: readonly string[], workingDays: number): CommandResult;
  bulkSet(rowIds: readonly string[], fields: Partial<TlRowEditable>): CommandResult;
  /** Adds tags to every row, keeping each row's own (one undo step). */
  addTags(rowIds: readonly string[], tags: readonly string[]): CommandResult;
  /** Returns the new row id. `afterId` null = first among siblings; undefined = last. */
  addRow(input: {
    parentId: string | null;
    level: TlLevel;
    afterId?: string | null;
    name?: string;
    fields?: Partial<TlRowEditable>;
  }): string;
  moveRow(
    rowId: string,
    target: { parentId: string | null; level: TlLevel; beforeId?: string | null },
  ): CommandResult;
  moveUp(rowId: string): CommandResult;
  moveDown(rowId: string): CommandResult;
  indent(rowId: string): CommandResult;
  outdent(rowId: string): CommandResult;
  deleteRows(rowIds: readonly string[]): CommandResult;
  restoreRows(rowIds: readonly string[]): CommandResult;
  duplicateRows(rowIds: readonly string[]): CommandResult;
  copy(rowIds: readonly string[]): Promise<CommandResult>;
  cut(rowIds: readonly string[]): Promise<CommandResult>;
  /** Pastes after `targetId` (or at the end of the board). */
  paste(targetId: string | null): Promise<CommandResult>;

  // -- dependencies ----------------------------------------------------------
  /** `strictness` defaults to the board's (flexible on a record-only board). */
  addDependency(
    predId: string,
    succId: string,
    type?: TlDepType,
    lagDays?: number,
    strictness?: TlDepStrictness,
  ): CommandResult;
  updateDependency(
    depId: string,
    fields: { type?: TlDepType; lagDays?: number; strictness?: TlDepStrictness | null },
  ): CommandResult;
  removeDependency(depId: string): CommandResult;

  // -- baselines ---------------------------------------------------------------
  saveBaseline(name: string): CommandResult;
  deleteBaseline(id: string): CommandResult;
  /** Loads the rows of a baseline for display (null hides it). */
  showBaseline(id: string | null): Promise<void>;
  /** Draws (or, with null, stops drawing) a time machine version's dates as ghost bars. */
  setPreview(preview: TlVersionPreview | null): void;

  // -- board -----------------------------------------------------------------
  updateBoard(fields: Partial<TlBoardEditable>): CommandResult;
  archiveBoard(): CommandResult;
  restoreBoard(): CommandResult;
  deleteBoard(): CommandResult;
  linkQuotation(projectId: string): CommandResult;
  unlinkQuotation(projectId: string): CommandResult;

  // -- history ---------------------------------------------------------------
  undo(): void;
  redo(): void;

  // -- selection and focus -----------------------------------------------------
  select(rowId: string, mode: 'replace' | 'toggle' | 'range'): void;
  selectAll(): void;
  clearSelection(): void;
  focus(rowId: string | null): void;
  setDragging(dragging: boolean): void;
  setShowCritical(on: boolean): void;
}

export type BoardStore = BoardState & BoardCommands;

export interface WorkspaceState {
  status: 'loading' | 'ready' | 'error';
  failure: TimelinesFailure | null;
  people: ReadonlyMap<string, TlPerson>;
  areas: readonly TlArea[];
  budgetGroups: readonly TlBudgetGroup[];
  settings: TlWorkspaceSettings;
  wrev: number;
}

export interface WorkspaceCommands {
  load(): Promise<void>;
  /** ADDED BY THE STATE LAYER. One poll of /workspace/changes. */
  sync(): Promise<void>;
  createPerson(fields: Partial<TlPersonEditable> & { name: string }): string;
  updatePerson(id: string, fields: Partial<TlPersonEditable>): CommandResult;
  deletePerson(id: string, reassignTo: string | null): CommandResult;
  createArea(name: string): string;
  updateArea(id: string, fields: { name?: string; position?: number }): CommandResult;
  deleteArea(id: string): CommandResult;
  createBudgetGroup(name: string, plannedMdTenths: number | null): string;
  updateBudgetGroup(
    id: string,
    fields: { name?: string; plannedMdTenths?: number | null },
  ): CommandResult;
  deleteBudgetGroup(id: string): CommandResult;
  updateSettings(fields: Partial<TlWorkspaceSettings>): CommandResult;
}

export type WorkspaceStore = WorkspaceState & WorkspaceCommands;

/** Everything a view announces through toasts. The screens under src/features/timelines subscribe. */
export type TimelinesEvent =
  | {
      kind: 'conflict';
      field: string | null;
      rowName: string | null;
      /** Re-applies the value this tab lost, over the server's. Absent when not a field edit. */
      retry?: () => void;
    }
  | { kind: 'deleted-elsewhere'; rowName: string | null; restore: () => void }
  | { kind: 'rejected'; reason: string }
  | {
      kind: 'cascade';
      moved: number;
      /** Each moved row's dates before the move and its link distance from the edit (1 = direct successor). */
      rows: readonly { id: string; from: readonly [string | null, string | null]; depth: number }[];
      undo: () => void;
    }
  | { kind: 'end-shifted'; rowName: string | null; end: string; days: number; undo: () => void }
  | { kind: 'deps-removed'; count: number }
  | { kind: 'deleted'; count: number; undo: () => void }
  /** An undo went out; `label` names the step (null when unnamed). */
  | { kind: 'undone'; label: string | null; redo: () => void }
  | { kind: 'redone'; label: string | null; undo: () => void }
  /**
   * An undo or redo was not sent (or the server refused part of it) because
   * someone changed what it would put back. `person` is from the board's
   * activity; null when it could not be found in time.
   */
  | { kind: 'not-undone'; itemName: string; person: string | null; redo: boolean }
  | { kind: 'saved' }
  | { kind: 'offline'; pending: number }
  | { kind: 'signed-out' }
  | { kind: 'permission-changed'; level: 'none' | 'read' | 'write' }
  | { kind: 'board-gone'; archived: boolean }
  | { kind: 'error'; message: string };
