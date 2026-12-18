// Forward-only schema migration. `migrate` normalises any accepted input up to
// the current schema version, backfilling `meta` when absent, then hands the
// result to validateAppState. Unknown / future versions are rejected, never guessed.

import type { AppState } from '@/domain/types';
import { APP_NAME } from '@/domain/period';
import { orderedQuarters } from '@/engine';
import { isRecord, validateAppState } from './validation';

// Defined in domain/ so the Node-side store can read it without pulling in the
// browser migration chain. Re-exported here because every caller imports it here.
export { CURRENT_SCHEMA_VERSION } from '@/domain/schemaVersion';
import { CURRENT_SCHEMA_VERSION } from '@/domain/schemaVersion';

export interface MigrateResult {
  ok: boolean;
  data?: AppState;
  errors?: string[];
}

type RawState = Record<string, unknown>;

/**
 * v1 -> v2: replace the legacy project `priced` boolean + `status` enum with a
 * single `pricing` state, and add a null `clientEstimate`.
 *   pricing = status === 'Removed' ? 'Descoped' : priced ? 'Priced' : 'New'
 * Idempotent: a v2 object (already carrying `pricing`) is left untouched.
 */
function migrateV1toV2(s: RawState): RawState {
  const next: RawState = { ...s };
  if (Array.isArray(next.projects)) {
    next.projects = next.projects.map((p: unknown) => {
      if (!isRecord(p)) return p;
      const project: Record<string, unknown> = { ...p };
      if (project.pricing === undefined) {
        project.pricing =
          project.status === 'Removed' ? 'Descoped' : project.priced ? 'Priced' : 'New';
      }
      if (project.clientEstimate === undefined) {
        project.clientEstimate = null;
      }
      delete project.priced;
      delete project.status;
      return project;
    });
  }
  return next;
}

/**
 * v2 -> v3: add the `estimateMonths` horizon (months shown in the estimate
 * grids). Backfilled from `period.months` (Q3) — pre-v3 states only estimated
 * the capacity quarter. Idempotent: an existing `estimateMonths` is preserved.
 */
function migrateV2toV3(s: RawState): RawState {
  const next: RawState = { ...s };
  if (next.estimateMonths === undefined) {
    const period = isRecord(next.period) ? next.period : undefined;
    const months = period && Array.isArray(period.months) ? period.months : [];
    next.estimateMonths = [...months];
  }
  return next;
}

/**
 * v3 -> v4: replace the project `pricing` enum + single `sowCode` with per-quarter
 * WO assignment (`woByQuarter`) and a `descoped` flag; add `rateOverride: null` to
 * every estimate row.
 *   descoped   = pricing === 'Descoped'
 *   woByQuarter = pricing === 'Priced' && sowCode ? { <each quarter>: sowCode } : {}
 *                 (quarters = orderedQuarters(estimateMonths ?? period.months))
 * Idempotent: a v4 project (already carrying `woByQuarter`/`descoped`) is left untouched.
 */
function migrateV3toV4(s: RawState): RawState {
  const next: RawState = { ...s };

  // Quarters the (Q3-only or wider) estimate horizon spans; fall back to period.months.
  const period = isRecord(next.period) ? next.period : undefined;
  const periodMonths = period && Array.isArray(period.months) ? period.months : [];
  const rawMonths = Array.isArray(next.estimateMonths) ? next.estimateMonths : periodMonths;
  const months = rawMonths.filter((m: unknown): m is string => typeof m === 'string');
  const quarters = orderedQuarters(months);

  if (Array.isArray(next.projects)) {
    next.projects = next.projects.map((p: unknown) => {
      if (!isRecord(p)) return p;
      const project: Record<string, unknown> = { ...p };
      if (project.woByQuarter === undefined) {
        const woByQuarter: Record<string, string> = {};
        if (project.pricing === 'Priced' && typeof project.sowCode === 'string') {
          for (const q of quarters) woByQuarter[q] = project.sowCode;
        }
        project.woByQuarter = woByQuarter;
      }
      if (project.descoped === undefined) {
        project.descoped = project.pricing === 'Descoped';
      }
      delete project.pricing;
      delete project.sowCode;
      return project;
    });
  }

  if (Array.isArray(next.estimateRows)) {
    next.estimateRows = next.estimateRows.map((r: unknown) => {
      if (!isRecord(r)) return r;
      const row: Record<string, unknown> = { ...r };
      if (row.rateOverride === undefined) {
        row.rateOverride = null;
      }
      return row;
    });
  }

  return next;
}

/**
 * v4 -> v5: per-project estimate horizon + optional dual-funding split.
 *   estimateMonths (per project) = the global horizon at migration time
 *                 (fall back to period.months) — pre-v5, every project shared it.
 *   fundingSplit  = null (single-source, unchanged behaviour).
 * The top-level `estimateMonths` is preserved as-is (it already equals the
 * union, since all projects shared it). Idempotent: a v5 project (already
 * carrying `estimateMonths`/`fundingSplit`) is left untouched.
 */
function migrateV4toV5(s: RawState): RawState {
  const next: RawState = { ...s };

  const period = isRecord(next.period) ? next.period : undefined;
  const periodMonths = period && Array.isArray(period.months) ? period.months : [];
  const rawMonths = Array.isArray(next.estimateMonths) ? next.estimateMonths : periodMonths;
  const globalMonths = rawMonths.filter((m: unknown): m is string => typeof m === 'string');

  if (Array.isArray(next.projects)) {
    next.projects = next.projects.map((p: unknown) => {
      if (!isRecord(p)) return p;
      const project: Record<string, unknown> = { ...p };
      if (project.estimateMonths === undefined) {
        project.estimateMonths = [...globalMonths];
      }
      if (project.fundingSplit === undefined) {
        project.fundingSplit = null;
      }
      return project;
    });
  }

  return next;
}

/**
 * v5 -> v6: add a per-project `createdAt` ISO timestamp (drives newest-first
 * ordering + the "Created …" label). Backfilled staggered by the project's
 * `order` off the state's meta.createdAt (or now), so relative age — and thus
 * the newest-first sort — is preserved for pre-v6 data. Idempotent: a project
 * that already carries `createdAt` is left untouched.
 */
function migrateV5toV6(s: RawState): RawState {
  const next: RawState = { ...s };
  const meta = isRecord(next.meta) ? next.meta : undefined;
  const baseIso = meta && typeof meta.createdAt === 'string' ? meta.createdAt : undefined;
  const parsed = baseIso ? Date.parse(baseIso) : NaN;
  const base = Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();

  if (Array.isArray(next.projects)) {
    next.projects = next.projects.map((p: unknown) => {
      if (!isRecord(p)) return p;
      const project: Record<string, unknown> = { ...p };
      if (typeof project.createdAt !== 'string') {
        // No real per-project timestamp exists pre-v6 — we don't fabricate a
        // history. Every legacy project takes the dataset's own createdAt (i.e.
        // "tracking started here"); the newest-first sort falls back to `order`
        // so their relative order is still correct. New projects get real dates.
        project.createdAt = base;
      }
      return project;
    });
  }
  return next;
}

/**
 * v6 -> v7: add a per-project `creditWo` (descoped-only). Backfilled to null —
 * pre-v7 descoped estimates always reduced pipeline, which null preserves.
 * Idempotent: a project already carrying `creditWo` is left untouched.
 */
function migrateV6toV7(s: RawState): RawState {
  const next: RawState = { ...s };
  if (Array.isArray(next.projects)) {
    next.projects = next.projects.map((p: unknown) => {
      if (!isRecord(p)) return p;
      const project: Record<string, unknown> = { ...p };
      if (project.creditWo === undefined) {
        project.creditWo = null;
      }
      return project;
    });
  }
  return next;
}

/**
 * v7 -> v8: add a per-project `description` free-text field. Backfilled to an
 * empty string — pre-v8 projects had no description. Idempotent: a project
 * already carrying `description` is left untouched.
 */
function migrateV7toV8(s: RawState): RawState {
  const next: RawState = { ...s };
  if (Array.isArray(next.projects)) {
    next.projects = next.projects.map((p: unknown) => {
      if (!isRecord(p)) return p;
      const project: Record<string, unknown> = { ...p };
      if (typeof project.description !== 'string') {
        project.description = '';
      }
      return project;
    });
  }
  return next;
}

/**
 * v8 -> v9: add the NEW (post-cutoff) flex rates to the global rateConfig,
 * backfilled from the snapshot's OWN legacy flex pair.
 *
 * READING THE CARD IS A CORRECTNESS FIX BEFORE IT IS A DISCLOSURE ONE. `feb6f40`
 * introduced the rate cutoff, `migrateV8toV9` and schema v9 in one commit, so a
 * v8 snapshot is by definition from before the cutoff existed: it had ONE flex
 * pair and every flex cell billed it. Copying that pair forward is therefore the
 * IDENTITY — the migrated snapshot prices exactly what it priced at v8.
 *
 * The backfill used to be a FIXED PAIR hard-coded here, and not even the live
 * card's — a rounding of it, a euro out on either side. So importing a v8
 * snapshot that held ANY post-cutoff project silently repriced it to numbers its
 * owner never agreed to. A migration must not move money, and this one no longer
 * can.
 *
 * Splitting the two cards is then an edit in Data & Settings rather than
 * something the importer guesses. Until someone makes it, the Rate column offers
 * one flex pair instead of a spurious era distinction — `rateCard` in
 * domain/rates.ts collapses the duplicate and drops the "legacy" label with it.
 *
 * Idempotent: a rateConfig already carrying the fields is left untouched. One
 * whose legacy pair is missing or non-numeric is left ALONE rather than given a
 * made-up number — validation then rejects the snapshot naming BOTH the legacy
 * field and the one that would have been derived from it, which is the honest
 * report: a card with no flex pair has nothing to read forward. The literal
 * backfill let exactly that snapshot import clean.
 */
function migrateV8toV9(s: RawState): RawState {
  const next: RawState = { ...s };
  if (isRecord(next.rateConfig)) {
    const rate: Record<string, unknown> = { ...next.rateConfig };
    if (typeof rate.newFlexSimpleRate !== 'number' && typeof rate.flexSimpleRate === 'number') {
      rate.newFlexSimpleRate = rate.flexSimpleRate;
    }
    if (typeof rate.newFlexPremiumRate !== 'number' && typeof rate.flexPremiumRate === 'number') {
      rate.newFlexPremiumRate = rate.flexPremiumRate;
    }
    next.rateConfig = rate;
  }
  return next;
}

/**
 * v9 -> v10: per-quarter roster membership. `resourceQuarters` is a new sparse
 * collection — a row means "this person is on the roster for this quarter".
 * The allocation cells cannot stand in for it: they are sparse, so "staffed at
 * 0 FTE" and "not staffed at all" are the same absence.
 *
 * Backfilled from the data on hand, by the rule this repo writes in three places
 * and needs to agree on: every quarter a resource has at least one allocation
 * in, plus `period.label` for a resource with none. The second clause is what
 * keeps anyone visible before the migration visible after it.
 *
 * THIS IS NOT THE MIGRATION THE STORE USES, and the distinction matters. The
 * browser never migrates a snapshot read at boot — `adoptBootSnapshot` hands it
 * straight to `replaceAll` — so a Postgres store is backfilled by
 * db/migrations/0003_resource_quarter.sql and this step covers the import and
 * fetch paths only. db/sqliteSource.ts derives the same thing for the
 * pre-Postgres file. db/migration0003.test.ts pins this against the SQL.
 *
 * Idempotent: an existing `resourceQuarters` is left untouched.
 */
function migrateV9toV10(s: RawState): RawState {
  const next: RawState = { ...s };
  if (next.resourceQuarters !== undefined) return next;

  const period = isRecord(next.period) ? next.period : undefined;
  const fallback = typeof period?.label === 'string' ? period.label : null;

  // Months per resource, then orderedQuarters() — which dedupes AND sorts
  // chronologically, so 'Q1.27' lands after 'Q3.26' rather than before it (a
  // lexical sort of quarter keys does not). Malformed month keys are dropped:
  // quarterKeyOf would turn one into `QNaN.__`.
  const monthsByResource = new Map<string, string[]>();
  if (Array.isArray(next.allocations)) {
    for (const a of next.allocations) {
      if (!isRecord(a) || typeof a.resourceId !== 'string' || typeof a.weekKey !== 'string') {
        continue;
      }
      const at = a.weekKey.lastIndexOf('-W');
      if (at < 0) continue;
      const month = a.weekKey.slice(0, at);
      if (!/^\d{4}-\d{2}$/.test(month)) continue;
      let months = monthsByResource.get(a.resourceId);
      if (!months) monthsByResource.set(a.resourceId, (months = []));
      months.push(month);
    }
  }

  // Walked in `resources` order, so the emitted array is the roster's order —
  // which is the `seq` the database stores for it.
  const out: Array<{ resourceId: string; quarterKey: string }> = [];
  if (Array.isArray(next.resources)) {
    for (const r of next.resources) {
      if (!isRecord(r) || typeof r.id !== 'string') continue;
      const months = monthsByResource.get(r.id);
      const quarters =
        months && months.length > 0 ? orderedQuarters(months) : fallback ? [fallback] : [];
      for (const quarterKey of quarters) out.push({ resourceId: r.id, quarterKey });
    }
  }

  next.resourceQuarters = out;
  return next;
}

/**
 * v10 -> v11: add a per-project `archived` flag. Backfilled to false — every
 * project that exists in a pre-v11 snapshot was in the plan, and false is the
 * only backfill that leaves the figures the file already showed untouched.
 * Idempotent: a project already carrying a boolean `archived` is left alone.
 *
 * THIS IS NOT THE MIGRATION THE STORE USES. The browser never migrates a
 * snapshot read at boot — `adoptBootSnapshot` hands it straight to `replaceAll`
 * — so a Postgres store gains the column from
 * db/migrations/0004_project_archived.sql, whose `DEFAULT false` is that path's
 * backfill, and this step covers the import and fetch paths only. The two must
 * agree, and they do: an existing project is live.
 */
function migrateV10toV11(s: RawState): RawState {
  const next: RawState = { ...s };
  if (Array.isArray(next.projects)) {
    next.projects = next.projects.map((p: unknown) => {
      if (!isRecord(p)) return p;
      const project: Record<string, unknown> = { ...p };
      if (typeof project.archived !== 'boolean') {
        project.archived = false;
      }
      return project;
    });
  }
  return next;
}

/**
 * v11 -> v12: add a per-project `manualRank`. Backfilled to null — "never placed
 * by hand", which is true of every project in a pre-v12 snapshot, and which the
 * Manual sort lists newest first, so an imported file reads exactly as before.
 *
 * Idempotent: a project already carrying a rank (or an explicit null) is left
 * alone.
 *
 * The same value db/migrations/0005_project_manual_rank.sql leaves in the column
 * (it adds it with no DEFAULT, so existing rows read NULL) and that
 * db/sqliteSource.ts supplies for the pre-Postgres file. Three paths, one value.
 */
function migrateV11toV12(s: RawState): RawState {
  const next: RawState = { ...s };
  if (Array.isArray(next.projects)) {
    next.projects = next.projects.map((p: unknown) => {
      if (!isRecord(p)) return p;
      if (p.manualRank === null || typeof p.manualRank === 'number') return p;
      return { ...p, manualRank: null };
    });
  }
  return next;
}

/**
 * v12 -> v13: Work Orders gain an optional `owner`, `startDate` and `endDate`.
 *
 * NOTHING TO BACKFILL, and the step exists anyway so the chain says what v13
 * is. All three are optional on `Sow` and absent means "not stated" -- which is
 * the truth about every WO in a pre-v13 file, and which reads as OPEN (no end
 * date). Supplying `null` would be the same value spelled differently and would
 * make an imported file differ from the store's own export, which omits them.
 *
 * The same absence db/migrations/0006_sow_owner_term.sql leaves (no DEFAULT, so
 * existing rows read NULL) and db/sqliteSource.ts presents for the pre-Postgres
 * file. Three paths, one value. A file that already carries them -- a v13 file
 * mislabelled v12 -- keeps them, and validateAppState judges them.
 */
function migrateV12toV13(s: RawState): RawState {
  return s;
}

/**
 * v13 -> v14: the project-name masterdata, `projectNames`, starts EMPTY.
 *
 * Nothing is backfilled from the projects, deliberately: which names are
 * standard is a decision, and reading one off the current names would bless
 * every tranche suffix and near-duplicate the list exists to retire. An empty
 * list flags nothing (src/derive/projectNames.ts), so a pre-v14 file looks
 * exactly as it did until somebody adds a name.
 *
 * The same empty list db/migrations/0007_project_name.sql creates and
 * db/sqliteSource.ts presents. Unlike v13's optional Sow fields this one is
 * SUPPLIED, not left absent: `projectNames` is a collection, every collection
 * must be an array (validateAppState, db/wire.ts), and the store's own export
 * always carries it. A file that already carries one -- a v14 file mislabelled
 * v13 -- keeps it, and validateAppState judges it.
 */
function migrateV13toV14(s: RawState): RawState {
  if (s.projectNames !== undefined) return s;
  return { ...s, projectNames: [] };
}

/**
 * v14 -> v15: the quotation <-> plan links, `planLinks`, and the DevOps tag
 * rulings, `tagRules`, start EMPTY.
 *
 * Nothing is derivable: a link is a person's decision that a quotation is
 * delivered by a plan in an imported file, and a ruling is a person's decision
 * that a DevOps tag counts as a project name; no file before v15 recorded either.
 * The same empty lists db/migrations/0008_plans.sql creates and
 * db/sqliteSource.ts presents. SUPPLIED rather than left absent, as v14's list
 * was: `planLinks` and `tagRules` are collections, and every collection must be
 * an array. Each is supplied on its own: a file that already carries one keeps
 * it, and validateAppState judges it.
 */
function migrateV14toV15(s: RawState): RawState {
  if (s.planLinks !== undefined && s.tagRules !== undefined) return s;
  const out = { ...s };
  if (out.planLinks === undefined) out.planLinks = [];
  if (out.tagRules === undefined) out.tagRules = [];
  return out;
}

/**
 * v15 -> v16: the DevOps story-point conversion, `deliveryConfig`, starts at 1
 * man-day per story point, and the archive of hidden burn lines, `burnArchive`,
 * starts EMPTY.
 *
 * Nothing is derivable: no file before v16 recorded either. Factor 1 is the one
 * value that changes no number -- a story point read as a man-day, which is what
 * Delivery plans did before the factor existed -- and is the row
 * db/migrations/0009_delivery_settings.sql inserts and db/sqliteSource.ts
 * presents. SUPPLIED rather than left absent, as v14 and v15's were: the object
 * and the collection are both required (validateAppState, db/wire.ts). Each is
 * supplied on its own: a file that already carries one keeps it, and
 * validateAppState judges it.
 */
function migrateV15toV16(s: RawState): RawState {
  if (s.deliveryConfig !== undefined && s.burnArchive !== undefined) return s;
  const out = { ...s };
  if (out.deliveryConfig === undefined) out.deliveryConfig = { mdPerSp: 1 };
  if (out.burnArchive === undefined) out.burnArchive = [];
  return out;
}

/**
 * The ordered migration chain, each step tagged with the version it produces.
 *
 * Every step is also individually idempotent, and until now the chain relied on
 * that alone: all eight ran on every payload, so a current v9 file was upgraded
 * eight times and only survived because each step happened to be defensive. The
 * `to` gate below makes that a property of the runner rather than a lucky
 * property of all eight steps — and one that stays true as steps are added.
 */
interface MigrationStep {
  /** The schema version this step produces. */
  to: number;
  apply: (s: RawState) => RawState;
}

const MIGRATIONS: ReadonlyArray<MigrationStep> = [
  { to: 2, apply: migrateV1toV2 },
  { to: 3, apply: migrateV2toV3 },
  { to: 4, apply: migrateV3toV4 },
  { to: 5, apply: migrateV4toV5 },
  { to: 6, apply: migrateV5toV6 },
  { to: 7, apply: migrateV6toV7 },
  { to: 8, apply: migrateV7toV8 },
  { to: 9, apply: migrateV8toV9 },
  { to: 10, apply: migrateV9toV10 },
  { to: 11, apply: migrateV10toV11 },
  { to: 12, apply: migrateV11toV12 },
  { to: 13, apply: migrateV12toV13 },
  { to: 14, apply: migrateV13toV14 },
  { to: 15, apply: migrateV14toV15 },
  { to: 16, apply: migrateV15toV16 },
];

/** A Work Order date that went through a JavaScript Date at UTC midnight and back out as JSON. */
const UTC_MIDNIGHT_TIMESTAMP = /^(\d{4}-\d{2}-\d{2})T00:00:00\.000Z$/;

/**
 * Turn a Work Order term written as '2026-01-05T00:00:00.000Z' back into
 * '2026-01-05'. EVERY OTHER VALUE IS LEFT ALONE for validateAppState to judge.
 *
 * WHY THIS EXISTS. On 2026-11-25 the server read every `sow.start_date` and
 * `end_date` as a Date (db/pg.ts, `neonConnection`: the driver's date override
 * reached only the first statement of a batch). Production runs in UTC, so each
 * one was that calendar date at UTC midnight, and a tab that loaded it and was
 * exported holds exactly this shape. The fix stops new ones, but those exports
 * hold the only copy of edits made while every save was refused, so importing
 * one has to work.
 *
 * ONLY THE EXACT UTC-MIDNIGHT FORM. Anything else -- '…T23:00:00.000Z' from a
 * server in another zone, an offset, a time of day -- is ambiguous about which
 * calendar day was meant, so it is refused rather than guessed. Import only:
 * db/wire.ts stays strict, because a PUT carrying this shape is a bug to see.
 */
function repairSowTermTimestamps(s: RawState): RawState {
  if (!Array.isArray(s.sows)) return s;
  let changed = false;
  const sows = s.sows.map((w: unknown) => {
    if (!isRecord(w)) return w;
    let next = w;
    for (const key of ['startDate', 'endDate'] as const) {
      const value = w[key];
      const m = typeof value === 'string' ? UTC_MIDNIGHT_TIMESTAMP.exec(value) : null;
      if (m) {
        if (next === w) next = { ...w };
        next[key] = m[1];
        changed = true;
      }
    }
    return next;
  });
  return changed ? { ...s, sows } : s;
}

export function migrate(raw: unknown): MigrateResult {
  if (!isRecord(raw)) {
    return { ok: false, errors: ['root is not an object'] };
  }

  const version = raw.schemaVersion;
  if (typeof version !== 'number' || !Number.isFinite(version)) {
    return { ok: false, errors: ['schemaVersion is missing or not a number'] };
  }
  if (version > CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [`schemaVersion ${version} is newer than supported (${CURRENT_SCHEMA_VERSION})`],
    };
  }

  // Shallow clone so the input is never mutated.
  let working: RawState = { ...raw };

  // Backfill meta if absent (older exports predate it).
  if (!isRecord(working.meta)) {
    const now = new Date().toISOString();
    working.meta = { appName: APP_NAME, createdAt: now, updatedAt: now };
  }

  // Run only the steps that actually move this payload forward.
  for (const step of MIGRATIONS) {
    if (version >= step.to) continue;
    working = step.apply(working);
  }
  working.schemaVersion = CURRENT_SCHEMA_VERSION;
  working = repairSowTermTimestamps(working);

  const { ok, errors } = validateAppState(working);
  if (!ok) {
    return { ok: false, errors };
  }
  return { ok: true, data: working as unknown as AppState };
}
