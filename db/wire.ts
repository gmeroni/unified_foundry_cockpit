// THE PARSED SCHEMA AT THE API EDGE. What a `PUT /api/state` body has to be
// before the database is allowed to see it.
//
// WHAT THIS REPLACES, and why it had to change. db/api.ts documented its 400 as
// "invalid JSON or a constraint violation", and the second half was
// constraint-violation-as-validation: the body was `JSON.parse`d, cast to
// `AppState`, and handed to `writeSnapshot`, which found out what it was by
// trying to store it. Three outcomes, none of them good for an internet-facing
// endpoint:
//
//   * `{"skillProfiles": null}` -- `data.skillProfiles.map` throws a TypeError,
//     which is not a SQLSTATE, so `isClientDataError` correctly refuses it and
//     the handler answers the REDACTED 500. A malformed body reported as "the
//     server could not complete this request", against a reference an operator
//     has to look up, for input the client got wrong. Wrong status, wasted log
//     line.
//   * `{"schemaVersion": "eleven"}` -- reaches Postgres, fails the integer cast
//     (22P02), and the 400 that comes back is the DRIVER's sentence about a
//     column name the client has never heard of.
//   * a snapshot missing `meta.appName` -- fourteen DELETEs run, ~660 rows
//     insert, and the LAST statement fails a NOT NULL. The transaction rolls
//     back, so nothing is lost; the cost is a full write's worth of work and a
//     write lock held for it, on a request that was never going to succeed.
//
// That was all acceptable while the only client was this app on localhost, which
// is what db/schema.sql's header says in as many words ("Phase 3 adds an
// explicit parsed schema at the API edge for the case where something else
// does"). This is that.
//
// IT DOES NOT REPLACE THE DATABASE AS THE AUTHORITY, and the split is exact:
//
//   * HERE: shape and type. Every field `writeSnapshot` reads, checked to be
//     present and of the right JavaScript type, with the bounds the columns
//     carry (finite, >= 0, a known funding source, a percentage in [0, 100]).
//     One pass, no queries, no lock.
//   * STILL THE SCHEMA: relationships. An `estimate.rowId` pointing at an
//     `estimateRow` that is not in the payload, a duplicate primary key, a
//     `creditWo` naming a SOW that does not exist -- those are foreign keys and
//     unique constraints, and re-implementing them here would mean a second
//     definition of the same rules that has to agree with the first. It would
//     also be the slower one: Postgres checks them with indexes.
//
// So `isClientDataError` in db/api.ts stays exactly as it is, and keeps its job:
// SQLSTATE class 22 and 23 describe the client's own payload and may say so,
// everything else is redacted. What changes is that class 22 becomes nearly
// unreachable -- a type error is caught here now -- and class 23 becomes what it
// always claimed to be, a real constraint violation. This file is not a
// replacement for that narrowing; it is what makes the narrowing's own comment
// true.
//
// WHY NOT `validateAppState` FROM src/state/validation.ts. Two reasons, and the
// mechanical one is not the important one.
//
//   * Mechanically: that module imports through the `@/` alias and without file
//     extensions, and everything under db/ has to run under bare `node file.ts`
//     (db/portability.test.ts spawns a real node process per module), where
//     neither resolves. This file imports ../src/domain/generated.ts, which has
//     no imports at all, so it survives.
//   * Substantively: the two answer different questions. `validateAppState` is
//     the IMPORT gate -- "is this JSON a plausible AppState to load into the
//     store?" -- and it is deliberately lenient, because a user pasting an
//     exported file should not be refused over a field no view reads. This is the
//     WRITE gate -- "is this exactly the shape `writeSnapshot` reads?" -- and it
//     is stricter, because the fields it adds (meta.appName, period.label,
//     project.name, every `order`) are the ones that become NOT NULL columns.
//     Folding them into one function would produce a base plus two extensions,
//     which is more machinery than the overlap costs.
//
//   THE TWO ARE HELD IN STEP BY A TEST RATHER THAN BY AN ARGUMENT. db/wire.test.ts
//   round-trips: every snapshot `assembleSnapshot` can produce must parse, and
//   `seedState()` must parse. Those are the only two sources a legitimate PUT
//   ever has -- the client's snapshot came from one of them -- so if this file
//   is ever stricter than the app, that test is what fails.
//
// PARSE, DON'T VALIDATE. `parseSnapshot` returns a typed `AppState` on success,
// so the caller cannot forget to check: there is no path from a body to
// `store.write` that does not go through a narrowed value. `db/api.ts`'s
// `parsed = JSON.parse(body) as AppState` -- a cast, which is a promise the
// compiler cannot keep -- is what that replaces.
//
// EVERY ERROR MESSAGE IS WRITTEN HERE, and none of them interpolates a VALUE.
// They name a path (`projects[3].fundingSource`) and the requirement, never what
// was sent. That is not privacy theatre: the body of a rejected PUT is echoed
// into a 400 that goes back over the network, and a message that quoted the
// value would be a reflection primitive. Paths only.

import { APP_STATE_COLLECTIONS, FUNDING_SOURCES } from '../src/domain/generated.ts';
import {
  isIsoDate,
  isTermOrdered,
  isValidOwner,
  SOW_OWNER_MAX_LENGTH,
} from '../src/domain/sowFields.ts';
import type { AppState } from '../src/domain/types.ts';

/** How many messages a 400 carries. Enough to fix the payload, not enough to be a denial of service by response size. */
export const MAX_ERRORS = 20;

export type ParseResult =
  | { readonly ok: true; readonly data: AppState }
  | { readonly ok: false; readonly errors: readonly string[] };

/**
 * The `rate_config` fields, spelled out.
 *
 * A local list rather than the generated `RATE_NUMERIC_KEYS`, for the reason
 * `parseSnapshot` gives at its use site -- and it is the same set, which
 * db/wire.test.ts asserts, so "spelled out" cannot drift into "out of date".
 */
const RATE_KEYS = [
  'baselineThresholdMD',
  'baselineRate',
  'flexSimpleRate',
  'flexPremiumRate',
  'newFlexSimpleRate',
  'newFlexPremiumRate',
] as const;

/**
 * A collector that stops recording after MAX_ERRORS.
 *
 * A snapshot is ~660 rows; a payload with the wrong type for one field of every
 * row would otherwise produce a 400 larger than the request that caused it.
 *
 * `messages.length > 0` IS A SOUND REFUSAL SIGNAL, and it is worth saying why
 * rather than leaving it to be re-derived: `push` appends whenever
 * `messages.length < MAX_ERRORS`, so the FIRST error always lands. A non-empty
 * `messages` and "something was wrong" are therefore the same fact for any
 * MAX_ERRORS above zero.
 *
 * THE FIRST DRAFT KEPT A SEPARATE COUNTER for this, on the theory that a cap
 * could make "no messages" start meaning "valid". It could not -- and the proof
 * is that removing the counter changed no test's outcome, which is the
 * definition of machinery with no reachable failure mode. Deleted rather than
 * documented, on the same grounds vitest.config.ts deletes its inert options:
 * a comment defending an inert line is weaker than not having the line.
 *
 * A closure rather than a class, and not for taste: everything under db/ has to
 * run under bare `node file.ts` -- type stripping only, no code generation --
 * and this file has no need to find out which class-member modifiers that
 * supports. db/portability.test.ts is the enforcement; two fields in a closure
 * is the way not to test its edges.
 */
interface Errors {
  push(message: string): void;
  readonly messages: string[];
}

function collector(): Errors {
  const messages: string[] = [];
  return {
    messages,
    push: (message: string) => {
      if (messages.length < MAX_ERRORS) messages.push(message);
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A finite number. NOT `typeof x === 'number'`, which is true of NaN and
 * Infinity -- both of which satisfy `>= 0` in Postgres, because it sorts NaN
 * above every value. db/migrations/0002_reject_nan_and_infinity.sql is the
 * database's half of this; a single NaN cell NaNs every euro in every view.
 *
 * JSON cannot express NaN or Infinity as literals, so this is unreachable from a
 * well-formed body -- and `1e999` parses to Infinity, which is how it is
 * reached.
 */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** A finite number >= 0: every rate, FTE, percentage and euro figure in the store. */
function isNonNegative(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

/** An integer, for the columns that are `integer` rather than `double precision`. */
function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

/** `null` or a finite number >= 0 -- the nullable money columns. */
function isNullableNonNegative(value: unknown): boolean {
  return value === null || isNonNegative(value);
}

/** A non-empty array of strings: a month horizon. */
function isMonthList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(isString);
}

/**
 * Per-element checks, one per collection, keyed by the GENERATED list.
 *
 * Keyed by `AppStateCollection` and declared as a total `Record` rather than a
 * `Partial` one, which is the whole reason this is a table instead of eight
 * function calls: adding a table to db/schema.sql regenerates
 * APP_STATE_COLLECTIONS (scripts/gen-types.mjs), and a collection with no entry
 * here is then a COMPILE ERROR. src/state/validation.ts uses a `Partial` of the
 * same key type, so a new collection there is checked for being an array and
 * nothing else -- correct for an import gate, not correct for the write path,
 * where every column is NOT NULL until someone says otherwise.
 */
const ELEMENT: Record<
  (typeof APP_STATE_COLLECTIONS)[number],
  (row: Record<string, unknown>, at: string, errors: Errors) => void
> = {
  skillProfiles: (s, at, e) => {
    if (!isString(s.id)) e.push(`${at}.id must be a string`);
    if (!isString(s.name)) e.push(`${at}.name must be a string`);
    if (typeof s.premiumFlex !== 'boolean') e.push(`${at}.premiumFlex must be a boolean`);
    if (!isInteger(s.order)) e.push(`${at}.order must be an integer`);
  },

  resources: (r, at, e) => {
    if (!isString(r.id)) e.push(`${at}.id must be a string`);
    if (!isString(r.name)) e.push(`${at}.name must be a string`);
    if (!isString(r.area)) e.push(`${at}.area must be a string`);
    if (!isString(r.skillProfileId)) e.push(`${at}.skillProfileId must be a string`);
    if (!isInteger(r.order)) e.push(`${at}.order must be an integer`);
  },

  allocations: (a, at, e) => {
    if (!isString(a.resourceId)) e.push(`${at}.resourceId must be a string`);
    if (!isString(a.weekKey)) e.push(`${at}.weekKey must be a string`);
    if (!isNonNegative(a.fte)) e.push(`${at}.fte must be a finite number >= 0`);
  },

  // Shape, not shape-of-the-string: `quarterKey` is unvalidated text here for the
  // same reason woByQuarter's keys are. The `resource_id` foreign key and the
  // (resource_id, quarter_key) primary key are the schema's to enforce.
  resourceQuarters: (m, at, e) => {
    if (!isString(m.resourceId)) e.push(`${at}.resourceId must be a string`);
    if (!isString(m.quarterKey)) e.push(`${at}.quarterKey must be a string`);
  },

  projects: (p, at, e) => {
    if (!isString(p.id)) e.push(`${at}.id must be a string`);
    if (!isString(p.name)) e.push(`${at}.name must be a string`);
    if (!isString(p.description)) e.push(`${at}.description must be a string`);
    if (!isInteger(p.order)) e.push(`${at}.order must be an integer`);
    if (!isString(p.createdAt)) e.push(`${at}.createdAt must be a string`);
    if (!isFundingSource(p.fundingSource)) e.push(`${at}.fundingSource is not a known source`);
    if (typeof p.descoped !== 'boolean') e.push(`${at}.descoped must be a boolean`);
    if (!isNullableNonNegative(p.clientEstimate)) {
      e.push(`${at}.clientEstimate must be null or a finite number >= 0`);
    }
    if (!(p.creditWo === null || isString(p.creditWo))) {
      e.push(`${at}.creditWo must be null or a SOW code`);
    }
    if (!isMonthList(p.estimateMonths)) {
      e.push(`${at}.estimateMonths must be a non-empty array of strings`);
    }
    if (!isQuarterMap(p.woByQuarter)) {
      // "whose values are", not "mapping quarter keys to": only the values are
      // checked, because `project_wo.quarter_key` is plain `text NOT NULL` and
      // the schema constrains no format. A message promising a key check this
      // does not perform would be the kind of comment that outlives its code.
      e.push(`${at}.woByQuarter must be an object whose values are SOW codes`);
    }
    if (typeof p.archived !== 'boolean') e.push(`${at}.archived must be a boolean`);
    // MISSING IS REFUSED, NOT READ AS NULL, and the difference is a lost order.
    // `null` is a real value ("never placed by hand"); an absent key is a tab
    // still running a pre-v12 bundle, and writing its projects as null would
    // erase every rank anybody set. A 400 leaves that tab's edit in the tab and
    // the store's order intact -- db/migrations/0005_project_manual_rank.sql.
    if (!(p.manualRank === null || (isInteger(p.manualRank) && p.manualRank >= 0))) {
      e.push(`${at}.manualRank must be null or an integer >= 0`);
    }
    checkFundingSplit(p.fundingSplit, `${at}.fundingSplit`, p.fundingSource, e);
  },

  estimateRows: (r, at, e) => {
    if (!isString(r.id)) e.push(`${at}.id must be a string`);
    if (!isString(r.projectId)) e.push(`${at}.projectId must be a string`);
    if (!isString(r.roleLabel)) e.push(`${at}.roleLabel must be a string`);
    if (!isString(r.skillProfileId)) e.push(`${at}.skillProfileId must be a string`);
    if (!isInteger(r.order)) e.push(`${at}.order must be an integer`);
    if (!isNullableNonNegative(r.rateOverride)) {
      e.push(`${at}.rateOverride must be null or a finite number >= 0`);
    }
  },

  estimates: (s, at, e) => {
    if (!isString(s.rowId)) e.push(`${at}.rowId must be a string`);
    if (!isString(s.monthKey)) e.push(`${at}.monthKey must be a string`);
    if (!isNonNegative(s.fte)) e.push(`${at}.fte must be a finite number >= 0`);
  },

  // `label` and `overrideValue` are OPTIONAL on Sow and the column is nullable,
  // so `undefined` is legal here and `?? null` is what db/snapshot.ts stores.
  // assembleSnapshot omits them rather than emitting null, to reproduce the
  // snapshot the JSON store held -- so a round trip presents them absent, and
  // rejecting absent would reject the store's own output.
  sows: (s, at, e) => {
    if (!isString(s.code)) e.push(`${at}.code must be a string`);
    if (!isInteger(s.order)) e.push(`${at}.order must be an integer`);
    if (!(s.label === undefined || s.label === null || isString(s.label))) {
      e.push(`${at}.label must be a string when present`);
    }
    if (!(s.overrideValue === undefined || isNullableNonNegative(s.overrideValue))) {
      e.push(`${at}.overrideValue must be null or a finite number >= 0 when present`);
    }
    // Owner and term (schema v13): optional like `label`, for the same reason --
    // assembleSnapshot omits a NULL one -- so ABSENT IS ACCEPTED, unlike
    // `manualRank`. A v12 tab that would erase them is stopped by the schema
    // version (StaleSchemaError), not here: db/migrations/0006_sow_owner_term.sql.
    if (!(s.owner === undefined || s.owner === null || isValidOwner(s.owner))) {
      e.push(
        `${at}.owner must be null or a string of at most ${SOW_OWNER_MAX_LENGTH} characters when present`,
      );
    }
    const startOk = s.startDate === undefined || s.startDate === null || isIsoDate(s.startDate);
    const endOk = s.endDate === undefined || s.endDate === null || isIsoDate(s.endDate);
    if (!startOk) e.push(`${at}.startDate must be null or a calendar date YYYY-MM-DD when present`);
    if (!endOk) e.push(`${at}.endDate must be null or a calendar date YYYY-MM-DD when present`);
    // sow_term_runs_forward, one round trip earlier and with a path.
    if (
      startOk &&
      endOk &&
      !isTermOrdered(
        s.startDate as string | null | undefined,
        s.endDate as string | null | undefined,
      )
    ) {
      e.push(`${at}.endDate must not be before startDate`);
    }
  },

  // `business_days` is an `integer` column, not a double, and this is the one
  // place the wire type and the column type differ enough to matter: 20.5
  // business days would be silently ROUNDED by Postgres rather than refused,
  // because there is a cast. src/state/validation.ts accepts it (any finite
  // number >= 0), which is right for an import it is about to migrate and wrong
  // for a write.
  businessDayOverrides: (b, at, e) => {
    if (!isString(b.monthKey)) e.push(`${at}.monthKey must be a string`);
    if (!isInteger(b.businessDays) || b.businessDays < 0) {
      e.push(`${at}.businessDays must be an integer >= 0`);
    }
  },

  // The project-name masterdata (schema v14). `project_name_name_trimmed` one
  // round trip earlier and with a path -- a single-row CHECK, so stating it here
  // is the `checkFundingSplit` case, not a second copy of a relationship. The
  // case-insensitive UNIQUE stays the index's: it is across rows, which is the
  // half of the split the header leaves to the schema. A MISSING `projectNames`
  // is refused by the array check every collection gets, which is what stops a
  // v13 tab erasing the list (db/migrations/0007_project_name.sql).
  projectNames: (n, at, e) => {
    if (!isString(n.id)) e.push(`${at}.id must be a string`);
    if (!isString(n.name) || n.name === '' || n.name !== n.name.trim()) {
      e.push(`${at}.name must be a non-empty string with no surrounding whitespace`);
    }
  },

  // Quotation <-> plan links (schema v15). `plan_link_plan_id_trimmed` one round
  // trip earlier and with a path. `projectId` pointing at a project that exists,
  // and the (projectId, planId) pair being unique, are relationships and stay the
  // foreign key's and the primary key's. A MISSING `planLinks` is refused by the
  // array check every collection gets, which is what stops a v14 tab erasing the
  // links (db/migrations/0008_plans.sql).
  planLinks: (l, at, e) => {
    if (!isString(l.projectId)) e.push(`${at}.projectId must be a string`);
    if (!isString(l.planId) || l.planId === '' || l.planId !== l.planId.trim()) {
      e.push(`${at}.planId must be a non-empty string with no surrounding whitespace`);
    }
  },

  // DevOps tag rulings (schema v15). `devops_tag_rule_tag_trimmed` and
  // `devops_tag_rule_project_name_trimmed` one round trip earlier and with a path.
  // `projectName` is NULL for "not project work"; present, it is non-empty and
  // trimmed. Two tags that differ only by case are ONE rule, which is the app's
  // rule (src/state/validation.ts) and not the database's. A MISSING `tagRules` is
  // refused by the array check every collection gets, which is what stops a v14
  // tab erasing the rulings (db/migrations/0008_plans.sql).
  tagRules: (r, at, e) => {
    if (!isString(r.tag) || r.tag === '' || r.tag !== r.tag.trim()) {
      e.push(`${at}.tag must be a non-empty string with no surrounding whitespace`);
    }
    if (
      r.projectName !== null &&
      (!isString(r.projectName) || r.projectName === '' || r.projectName !== r.projectName.trim())
    ) {
      e.push(`${at}.projectName must be null or a non-empty string with no surrounding whitespace`);
    }
  },

  // Archived burn lines (schema v16). `burn_archive_project_name_trimmed` one round
  // trip earlier and with a path. Two names that differ only by case are ONE entry,
  // which is the app's rule (src/state/validation.ts) and not the database's. A
  // MISSING `burnArchive` is refused by the array check every collection gets,
  // which is what stops a v15 tab erasing the archive
  // (db/migrations/0009_delivery_settings.sql).
  burnArchive: (b, at, e) => {
    if (
      !isString(b.projectName) ||
      b.projectName === '' ||
      b.projectName !== b.projectName.trim()
    ) {
      e.push(`${at}.projectName must be a non-empty string with no surrounding whitespace`);
    }
  },
};

function isFundingSource(value: unknown): boolean {
  return isString(value) && (FUNDING_SOURCES as readonly string[]).includes(value);
}

/** `woByQuarter`: a plain object of quarter key -> SOW code, and nothing else. */
function isQuarterMap(value: unknown): boolean {
  return isRecord(value) && Object.values(value).every(isString);
}

/**
 * The dual-funding split, or `null`.
 *
 * The `secondarySource !== fundingSource` check is HERE as well as in the schema
 * (`CHECK (secondary_source IS NULL OR secondary_source <> funding_source)`),
 * which looks like the duplication the header just argued against. It is not the
 * same category: that is a single-row CHECK on two columns of the row being
 * inserted, so stating it here costs one comparison and no second source of
 * truth about relationships. A foreign key would be the other thing, and there
 * is none of that in this file.
 */
function checkFundingSplit(value: unknown, at: string, primary: unknown, errors: Errors): void {
  if (value === null) return;
  if (!isRecord(value)) {
    errors.push(`${at} must be null or an object`);
    return;
  }
  if (!isFundingSource(value.secondarySource)) {
    errors.push(`${at}.secondarySource is not a known source`);
  } else if (value.secondarySource === primary) {
    errors.push(`${at}.secondarySource must differ from the project's primary source`);
  }
  const pct = value.secondaryPct;
  if (!isFiniteNumber(pct) || pct < 0 || pct > 100) {
    errors.push(`${at}.secondaryPct must be a number in [0, 100]`);
  }
}

/**
 * A request body -> an `AppState` the write path can take, or the reasons it
 * cannot.
 *
 * ONE FUNCTION FOR PARSE AND CHECK, so there is no intermediate value with the
 * type of a snapshot and the contents of a request. `JSON.parse` failing and the
 * schema refusing are reported the same way -- both are "your body is not a
 * snapshot" -- but they are told apart in the message, which is the one thing
 * the old combined 400 could not do.
 */
export function parseSnapshot(body: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    // Deliberately not the parser's own message. `JSON.parse` quotes the
    // offending fragment of the input ("Unexpected token } in JSON at position
    // 4711" is the friendly version; V8 also emits the surrounding text), and
    // this string is going into a response body.
    return { ok: false, errors: ['body is not valid JSON'] };
  }

  const errors = collector();
  if (!isRecord(raw)) return { ok: false, errors: ['body is not a JSON object'] };

  if (!isInteger(raw.schemaVersion)) errors.push('schemaVersion must be an integer');

  const period = raw.period;
  if (!isRecord(period)) {
    errors.push('period must be an object');
  } else {
    if (!isString(period.label)) errors.push('period.label must be a string');
    // Exactly three, because the capacity quarter is three months and
    // `period_month` is written from this array. src/state/validation.ts pins
    // the same 3.
    if (!isMonthList(period.months) || period.months.length !== 3) {
      errors.push('period.months must be an array of exactly 3 strings');
    }
  }

  if (!isMonthList(raw.estimateMonths)) {
    errors.push('estimateMonths must be a non-empty array of strings');
  }

  const meta = raw.meta;
  if (!isRecord(meta)) {
    errors.push('meta must be an object');
  } else {
    // Three NOT NULL text columns on `meta`, and the reason they are checked at
    // all: a snapshot missing `meta.appName` used to run fourteen DELETEs and
    // ~660 inserts before the LAST statement failed the constraint.
    if (!isString(meta.appName)) errors.push('meta.appName must be a string');
    if (!isString(meta.createdAt)) errors.push('meta.createdAt must be a string');
    if (!isString(meta.updatedAt)) errors.push('meta.updatedAt must be a string');
  }

  const rate = raw.rateConfig;
  if (!isRecord(rate)) {
    errors.push('rateConfig must be an object');
  } else {
    if (!isString(rate.currency)) errors.push('rateConfig.currency must be a string');
    // NOT `RATE_NUMERIC_KEYS`, and this is worth a line because it is the one
    // place this file does not use the generated list. That constant is derived
    // from the `rate_config` COLUMNS, and every column there happens to be a
    // non-negative double -- so walking it would be right today and would
    // silently accept a negative value the day a signed column is added.
    // db/schemaParity.test.ts is what catches a column this list has not
    // learned about.
    for (const key of RATE_KEYS) {
      if (!isNonNegative(rate[key])) {
        errors.push(`rateConfig.${key} must be a finite number >= 0`);
      }
    }
  }

  // `delivery_config` (schema v16): one strictly positive, finite number. Strictly,
  // because 0 would zero every burn figure; the finite half is what the column's
  // CHECK refuses and this refuses a round trip earlier. A MISSING object is refused
  // here, which is what stops a v15 tab erasing the factor.
  const delivery = raw.deliveryConfig;
  if (!isRecord(delivery)) {
    errors.push('deliveryConfig must be an object');
  } else if (
    typeof delivery.mdPerSp !== 'number' ||
    !Number.isFinite(delivery.mdPerSp) ||
    delivery.mdPerSp <= 0
  ) {
    errors.push('deliveryConfig.mdPerSp must be a finite number > 0');
  }

  for (const key of APP_STATE_COLLECTIONS) {
    const value = raw[key];
    if (!Array.isArray(value)) {
      errors.push(`${key} must be an array`);
      continue;
    }
    const check = ELEMENT[key];
    value.forEach((row: unknown, i: number) => {
      const at = `${key}[${i}]`;
      if (!isRecord(row)) {
        errors.push(`${at} must be an object`);
        return;
      }
      check(row, at, errors);
    });
  }

  if (errors.messages.length > 0) return { ok: false, errors: errors.messages };
  // The one cast in this file, and it is earned: every field the type declares
  // has been checked above, so this is the point where "unknown that passed the
  // checks" becomes "AppState". `db/wire.test.ts` is what keeps the two in step
  // -- a field added to AppState with no check here is invisible to the compiler,
  // which is exactly what the round-trip test exists to catch.
  return { ok: true, data: raw as unknown as AppState };
}
