// The parsed schema at the API edge: what it accepts, and everything it refuses.
//
// THE ROUND TRIP IS THE MOST IMPORTANT TEST IN THIS FILE, and it is the one that
// looks least like a test. db/wire.ts is deliberately STRICTER than
// src/state/validation.ts -- it checks every field `writeSnapshot` sends to a
// NOT NULL column, which the import gate leaves alone. Strictness is only safe
// if it accepts everything the app can legitimately send, and a legitimate PUT
// has exactly two sources: a snapshot that came out of `assembleSnapshot`, or
// `seedState()`. Both are exercised here against a real store. If this file ever
// becomes stricter than the app, these are what fail -- not a user's autosave.
//
// EVERY REFUSAL NAMES THE COLUMN IT PROTECTS. That is not decoration: it is how
// the next reader tells "this check earns its place" from "this check is a guess
// about what might be wrong". A check with no column behind it is a check that
// will eventually reject a payload the app sends.
//
// NO ASSERTION ON A VALUE APPEARING IN A MESSAGE, and one that asserts the
// opposite. The 400 body goes back over the network, so an error message that
// quoted the submitted value would be a reflection primitive; `parseSnapshot`
// emits paths only, and the last describe holds that.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StateStore } from './store.ts';
import { MAX_ERRORS, parseSnapshot } from './wire.ts';
import { RATE_NUMERIC_KEYS } from '../src/domain/generated';
import { SOW_OWNER_MAX_LENGTH } from '../src/domain/sowFields';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types';

let store: StateStore;

beforeAll(async () => {
  store = await StateStore.open({ log: () => {} });
});

afterAll(async () => {
  await store.close();
});

/** The seed, as JSON, parsed back -- so a test can mutate one field of a valid snapshot. */
function valid(): AppState {
  return JSON.parse(JSON.stringify(seedState())) as AppState;
}

/** `parseSnapshot` over an object, which is how every test here calls it. */
function parse(state: unknown) {
  return parseSnapshot(JSON.stringify(state));
}

/** The errors from a refusal, or a failure if it was accepted. */
function errorsFrom(state: unknown): readonly string[] {
  const result = parse(state);
  expect(result.ok, 'this payload must be refused').toBe(false);
  return result.ok ? [] : result.errors;
}

describe('it accepts everything the app can legitimately send', () => {
  it('accepts seedState(), which is what a client seeds an empty store with', () => {
    // The path `createInitialSnapshot` takes: `saveToServer(seedState())` on an
    // embedded store that bootstrapped without db/seed.sql. If this were
    // refused, `npm run dev` on a fresh machine would 400 on its first write.
    const result = parse(seedState());
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('accepts a snapshot READ BACK OUT OF THE STORE, field for field', async () => {
    // THE ROUND TRIP. `assembleSnapshot` is the only other source of a
    // legitimate PUT body -- every autosave sends a snapshot descended from one
    // -- and it differs from `seedState()` in ways that matter here: `sow.label`
    // and `sow.overrideValue` are OMITTED rather than null when they are null in
    // the database, so a parser that required them would reject the store's own
    // output.
    const { data } = await store.read();
    const result = parse(data);
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('accepts a snapshot that has been through a real write and read', async () => {
    // One step further: write the seed, read it back, parse THAT. This is the
    // exact cycle an autosave performs, so it is the exact shape the parser has
    // to accept -- including whatever the drivers do to numbers on the way
    // through.
    await store.write(valid());
    const { data } = await store.read();
    expect(parse(data).ok).toBe(true);
  });

  it('accepts a sow with label and overrideValue ABSENT, present, or null', () => {
    // All three shapes exist. `Sow.label` and `Sow.overrideValue` are optional on
    // the type, the columns are nullable, and `assembleSnapshot` omits them while
    // `seedState` may set them -- so the parser has to take every combination or
    // it rejects one of its own two legitimate sources.
    const state = valid();
    const sow = state.sows[0]!;

    delete sow.label;
    delete sow.overrideValue;
    expect(parse(state).ok).toBe(true);

    sow.label = 'SOW-B2';
    sow.overrideValue = null;
    expect(parse(state).ok).toBe(true);

    sow.overrideValue = 123456.78;
    expect(parse(state).ok).toBe(true);
  });

  it('accepts a sow owner and term ABSENT, null, or valid -- absent is not refused', () => {
    // Unlike `manualRank`: assembleSnapshot omits a NULL owner/term, so absent
    // is the store's own encoding of "not stated". A v12 tab is stopped by the
    // schema version instead (db/migrations/0006_sow_owner_term.sql).
    const state = valid();
    const sow = state.sows[0]!;
    delete sow.owner;
    delete sow.startDate;
    delete sow.endDate;
    expect(parse(state).ok).toBe(true);

    sow.owner = null;
    sow.startDate = null;
    sow.endDate = null;
    expect(parse(state).ok).toBe(true);

    sow.owner = 'Ava Lindqvist';
    sow.startDate = '2028-02-29';
    sow.endDate = '2028-02-29';
    expect(parse(state).ok).toBe(true);
  });

  it('accepts an empty sparse collection, which is a store nobody has filled in', () => {
    const state = valid();
    state.allocations = [];
    state.estimates = [];
    expect(parse(state).ok).toBe(true);
  });

  it('accepts an empty resourceQuarters, because emptiness is never an error here', () => {
    // Unlike allocations/estimates, this is not a sparse CELL collection -- it
    // is the whole roster. Empty means "nobody staffed yet", not "missing",
    // and a fresh store (or one mid-import) legitimately has it.
    const state = valid();
    state.resourceQuarters = [];
    expect(parse(state).ok).toBe(true);
  });
});

describe('it refuses a body that is not a snapshot', () => {
  it('refuses invalid JSON without quoting the input', () => {
    // `JSON.parse`'s own message quotes the offending fragment ("Unexpected
    // token } in JSON at position 4711", and V8 also emits surrounding text),
    // and this body goes back over the network.
    const result = parseSnapshot('{ not json');
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors).toEqual(['body is not valid JSON']);
  });

  it('refuses a JSON array, a string and a number', () => {
    for (const body of ['[]', '"a snapshot"', '42', 'null', 'true']) {
      const result = parseSnapshot(body);
      expect(result.ok, body).toBe(false);
    }
  });

  it('refuses an empty object, naming every missing top-level field', () => {
    const errors = errorsFrom({});
    // The whole top level, so a payload from something that is not this app gets
    // one round trip rather than a dozen.
    expect(errors.join('\n')).toContain('schemaVersion');
    expect(errors.join('\n')).toContain('period must be an object');
    expect(errors.join('\n')).toContain('meta must be an object');
    expect(errors.join('\n')).toContain('rateConfig must be an object');
    expect(errors.join('\n')).toContain('projects must be an array');
  });
});

describe('it refuses what the mapper would have crashed on', () => {
  // These are the payloads that used to produce a REDACTED 500 -- the mapper
  // throws a TypeError, which is not a SQLSTATE, so `isClientDataError` refuses
  // it and `handleStateRequest` answers "the server could not complete this
  // request" against a reference. A malformed body reported as a server fault.
  it('refuses a collection that is null rather than an array', () => {
    const state = { ...valid(), skillProfiles: null };
    expect(errorsFrom(state)).toContain('skillProfiles must be an array');
  });

  it('refuses a resourceQuarters that is missing entirely', () => {
    // `data.resourceQuarters.map(...)` in db/snapshot.ts, which is a
    // TypeError on undefined -- the same class of bug every test in this
    // describe block exists to keep off the database.
    const state = valid();
    delete (state as { resourceQuarters?: unknown }).resourceQuarters;
    expect(errorsFrom(state)).toContain('resourceQuarters must be an array');
  });

  it('refuses a resourceQuarters that is an object rather than an array', () => {
    const state = { ...valid(), resourceQuarters: {} };
    expect(errorsFrom(state)).toContain('resourceQuarters must be an array');
  });

  it('refuses a collection element that is not an object', () => {
    const state = valid();
    (state.projects as unknown[])[0] = 'a project, apparently';
    expect(errorsFrom(state)).toContain('projects[0] must be an object');
  });

  it('refuses a missing period.months, which writeSnapshot maps over', () => {
    const state = valid();
    delete (state.period as { months?: unknown }).months;
    expect(errorsFrom(state).join('\n')).toContain('period.months');
  });

  it('refuses a project whose estimateMonths is missing', () => {
    // `data.projects.flatMap((p) => p.estimateMonths.map(...))` in
    // db/snapshot.ts, which is a TypeError on undefined.
    const state = valid();
    delete (state.projects[0] as { estimateMonths?: unknown }).estimateMonths;
    expect(errorsFrom(state)).toContain(
      'projects[0].estimateMonths must be a non-empty array of strings',
    );
  });

  it('refuses a project whose woByQuarter is not an object of strings', () => {
    // `Object.entries(p.woByQuarter)` maps into `project_wo.sow_code`, which is
    // `text NOT NULL REFERENCES sow(code)`.
    const state = valid();
    (state.projects[0] as { woByQuarter: unknown }).woByQuarter = { 'Q3.26': 5 };
    expect(errorsFrom(state)).toContain(
      'projects[0].woByQuarter must be an object whose values are SOW codes',
    );
  });
});

describe('it refuses what the SCHEMA would have refused, one round trip earlier', () => {
  // Each of these reached Postgres before: fourteen DELETEs, ~660 inserts, a
  // constraint, a rollback, and a 400 carrying the driver's sentence about a
  // column the client has never heard of.
  it('refuses a negative fte -- allocation_fte_check and estimate_fte_check', () => {
    const withBadAllocation = valid();
    withBadAllocation.allocations[0]!.fte = -0.5;
    expect(errorsFrom(withBadAllocation)).toContain(
      'allocations[0].fte must be a finite number >= 0',
    );

    const withBadEstimate = valid();
    withBadEstimate.estimates[0]!.fte = -1;
    expect(errorsFrom(withBadEstimate)).toContain('estimates[0].fte must be a finite number >= 0');
  });

  it('refuses Infinity, which satisfies >= 0 because Postgres sorts it above everything', () => {
    // `1e999` is how Infinity arrives through JSON: there is no `Infinity`
    // literal, so this is the ONLY reachable case, which is why the payload is
    // hand-assembled rather than mutated -- `JSON.stringify` would write `null`
    // for an Infinity, and the test would then be about null.
    // db/migrations/0002_reject_nan_and_infinity.sql is the database's half of
    // this; a single non-finite cell NaNs every euro in every view.
    const body = JSON.stringify(valid()).replace(
      '"estimates":[{',
      '"estimates":[{"rowId":"x","monthKey":"2026-07","fte":1e999},{',
    );
    expect(body, 'the estimates array must have been found').toContain('1e999');

    const result = parseSnapshot(body);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors).toContain(
      'estimates[0].fte must be a finite number >= 0',
    );
  });

  it('refuses a funding source the lookup table does not hold -- project_funding_source_fkey', () => {
    const state = valid();
    (state.projects[0] as { fundingSource: unknown }).fundingSource = 'EOS Imaginary';
    expect(errorsFrom(state)).toContain('projects[0].fundingSource is not a known source');
  });

  it('refuses a secondaryPct outside [0, 100] -- project_secondary_pct_check', () => {
    const state = valid();
    state.projects[0]!.fundingSplit = { secondarySource: 'D&A', secondaryPct: 150 };
    expect(errorsFrom(state)).toContain(
      'projects[0].fundingSplit.secondaryPct must be a number in [0, 100]',
    );
  });

  it('refuses a secondary source equal to the primary -- the row CHECK in db/schema.sql', () => {
    const state = valid();
    const project = state.projects[0]!;
    project.fundingSplit = { secondarySource: project.fundingSource, secondaryPct: 20 };
    expect(errorsFrom(state)).toContain(
      "projects[0].fundingSplit.secondarySource must differ from the project's primary source",
    );
  });

  it('refuses a non-integer businessDays, which Postgres would silently ROUND', () => {
    // THE ONE CASE WHERE THE WIRE TYPE AND THE COLUMN TYPE DIFFER ENOUGH TO
    // MATTER. `business_days` is `integer`, and Postgres COERCES rather than
    // refuses where a cast exists -- 20.5 becomes 21. src/state/validation.ts
    // accepts it (any finite number >= 0), which is right for an import it is
    // about to migrate and wrong for a write that changes a euro total.
    const state = valid();
    state.businessDayOverrides.push({ monthKey: '2026-07', businessDays: 20.5 });
    const at = state.businessDayOverrides.length - 1;
    expect(errorsFrom(state)).toContain(
      `businessDayOverrides[${at}].businessDays must be an integer >= 0`,
    );
  });

  it('refuses a missing meta field -- three NOT NULL text columns on `meta`', () => {
    // The example from db/wire.ts's header: this used to run the entire write and
    // fail on the LAST statement.
    for (const field of ['appName', 'createdAt', 'updatedAt'] as const) {
      const state = valid();
      delete (state.meta as Record<string, unknown>)[field];
      expect(errorsFrom(state)).toContain(`meta.${field} must be a string`);
    }
  });

  it('refuses a non-integer schemaVersion -- meta.schema_version is `integer`', () => {
    const state = { ...valid(), schemaVersion: 'eleven' };
    expect(errorsFrom(state)).toContain('schemaVersion must be an integer');
  });

  it('refuses a WO date the calendar does not have, or of the wrong type', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '2026-1-01', '01/03/2026', 20260101, '']) {
      const state = valid();
      (state.sows[0] as unknown as Record<string, unknown>).startDate = bad;
      (state.sows[0] as unknown as Record<string, unknown>).endDate = bad;
      const errors = errorsFrom(state);
      expect(errors, String(bad)).toContain(
        'sows[0].startDate must be null or a calendar date YYYY-MM-DD when present',
      );
      expect(errors, String(bad)).toContain(
        'sows[0].endDate must be null or a calendar date YYYY-MM-DD when present',
      );
    }
  });

  it('refuses a term that runs backwards -- sow_term_runs_forward', () => {
    const state = valid();
    state.sows[0]!.startDate = '2026-03-02';
    state.sows[0]!.endDate = '2026-03-01';
    expect(errorsFrom(state)).toContain('sows[0].endDate must not be before startDate');
  });

  it('refuses an owner that is not a string or is over-long', () => {
    for (const bad of [42, true, { name: 'x' }, 'x'.repeat(SOW_OWNER_MAX_LENGTH + 1)]) {
      const state = valid();
      (state.sows[0] as unknown as Record<string, unknown>).owner = bad;
      expect(errorsFrom(state), typeof bad).toContain(
        `sows[0].owner must be null or a string of at most ${SOW_OWNER_MAX_LENGTH} characters when present`,
      );
    }
    const atLimit = valid();
    atLimit.sows[0]!.owner = 'x'.repeat(SOW_OWNER_MAX_LENGTH);
    expect(parse(atLimit).ok).toBe(true);
  });

  it('refuses a MISSING manualRank rather than writing it as null', () => {
    // null is a value ("never placed by hand"); an absent key is a tab on a
    // pre-v12 bundle, and reading it as null would erase every rank set since.
    const state = valid() as unknown as Record<string, Record<string, unknown>[]>;
    delete state.projects![0]!.manualRank;
    expect(errorsFrom(state)).toContain('projects[0].manualRank must be null or an integer >= 0');
  });

  it('refuses a negative or fractional manualRank -- project_manual_rank_check', () => {
    for (const bad of [-1, 1.5, '2']) {
      const state = valid();
      (state.projects[0] as unknown as Record<string, unknown>).manualRank = bad;
      expect(errorsFrom(state), String(bad)).toContain(
        'projects[0].manualRank must be null or an integer >= 0',
      );
    }
    const ranked = valid();
    ranked.projects[0]!.manualRank = 0;
    expect(parse(ranked).ok).toBe(true);
  });

  it('refuses a missing `order`, which is `ord integer NOT NULL` on five tables', () => {
    const collections = ['skillProfiles', 'resources', 'projects', 'estimateRows', 'sows'] as const;
    for (const collection of collections) {
      const state = valid() as unknown as Record<string, Record<string, unknown>[]>;
      delete state[collection]![0]!.order;
      expect(errorsFrom(state), collection).toContain(`${collection}[0].order must be an integer`);
    }
  });

  it('refuses a negative rate -- every rate_config column has a >= 0 CHECK', () => {
    for (const key of RATE_NUMERIC_KEYS) {
      const state = valid();
      state.rateConfig[key] = -1;
      expect(errorsFrom(state), key).toContain(`rateConfig.${key} must be a finite number >= 0`);
    }
  });

  it('checks exactly the rate_config columns the generated list names', () => {
    // db/wire.ts keeps its own list rather than walking RATE_NUMERIC_KEYS, because
    // that constant is derived from the COLUMNS and every column there happens to
    // be non-negative today -- walking it would be right now and silently wrong
    // the day a signed column is added. This is what stops "spelled out" drifting
    // into "out of date".
    const missingEverything = errorsFrom({ ...valid(), rateConfig: {} });
    for (const key of RATE_NUMERIC_KEYS) {
      expect(missingEverything, key).toContain(`rateConfig.${key} must be a finite number >= 0`);
    }
    expect(missingEverything).toContain('rateConfig.currency must be a string');
  });

  it('refuses a resourceQuarter whose resourceId is not a string -- resource_quarter.resource_id', () => {
    // Reaching Postgres, a number here would be coerced to its stringified
    // text (schema.sql's header: "a name of 12345 becomes '12345'") and then
    // fail the resource_id foreign key instead -- refused here, one round
    // trip earlier, with a message that names the field rather than the
    // driver's constraint name. Nothing is written either way: parseSnapshot
    // takes no query and db/api.ts never calls store.write on a refusal.
    const state = { ...valid(), resourceQuarters: [{ resourceId: 5, quarterKey: 'Q3.26' }] };
    expect(errorsFrom(state)).toContain('resourceQuarters[0].resourceId must be a string');
  });

  it('refuses a resourceQuarter whose quarterKey is not a string -- resource_quarter.quarter_key NOT NULL', () => {
    const state = { ...valid(), resourceQuarters: [{ resourceId: 'r1', quarterKey: null }] };
    expect(errorsFrom(state)).toContain('resourceQuarters[0].quarterKey must be a string');
  });
});

describe('it leaves the RELATIONSHIPS to the database', () => {
  it('accepts a dangling rowId, because a foreign key is what knows', () => {
    // NOT an omission. Re-implementing referential integrity here would mean a
    // second definition of the same rules that has to agree with the first, and
    // it would be the slower one -- Postgres checks them with indexes. So a
    // dangling reference is 23503 from the store, which `isClientDataError` in
    // db/api.ts lets through with the constraint name, and db/api.test.ts's
    // "rejects a snapshot the SCHEMA refuses" is the end-to-end half.
    const state = valid();
    state.estimates[0]!.rowId = 'no-such-estimate-row';
    expect(parse(state).ok).toBe(true);
  });

  it('accepts a duplicate id, because a primary key is what knows', () => {
    const state = valid();
    state.skillProfiles.push({ ...state.skillProfiles[0]! });
    expect(parse(state).ok).toBe(true);
  });

  it('accepts a quarterKey of any shape (known gap -- same reason woByQuarter keys are unchecked)', () => {
    // Not a relationship, but the same kind of deliberate looseness this
    // describe block is for: resource_quarter.quarter_key is plain `text NOT
    // NULL` with no format constraint (db/migrations/0003_resource_quarter.sql),
    // there is no quarter table to validate against, and ELEMENT.resourceQuarters
    // in db/wire.ts says so in as many words -- "quarterKey is unvalidated text
    // here for the same reason woByQuarter's keys are". Documented as a passing
    // test rather than left to be discovered.
    const state = {
      ...valid(),
      resourceQuarters: [{ resourceId: 'res-01', quarterKey: 'not-a-quarter' }],
    };
    expect(parse(state).ok).toBe(true);
  });
});

describe('the error list', () => {
  it('is capped, so a hostile payload cannot make the response bigger than the request', () => {
    // ~660 rows with the wrong type in every one of them would otherwise produce
    // a 400 larger than the body that caused it.
    const state = valid();
    state.estimates = Array.from({ length: 500 }, () => ({
      rowId: 1 as unknown as string,
      monthKey: 2 as unknown as string,
      fte: 'x' as unknown as number,
    }));

    const errors = errorsFrom(state);
    expect(errors.length).toBe(MAX_ERRORS);
  });

  it('still REFUSES a payload wrong in five hundred places', () => {
    // The other half of the cap: capped output, uncapped refusal.
    //
    // AN EARLIER VERSION OF THIS TEST CLAIMED MORE THAN IT COULD SHOW. It said a
    // separate error COUNT was "what makes the cap safe" -- that without it "no
    // messages" could start meaning "valid". A mutation run proved otherwise:
    // deleting the counter changed no test's outcome, because `push` appends
    // whenever `messages.length < MAX_ERRORS`, so the first error always lands
    // and a non-empty list is the same fact as "something was wrong". The
    // counter is gone (db/wire.ts's `collector` records why) and this test now
    // pins what it can actually observe.
    const state = valid();
    state.estimates = Array.from({ length: 500 }, () => ({}) as never);

    const result = parse(state);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors.length).toBe(MAX_ERRORS);
  });

  it('names PATHS and never quotes a submitted value', () => {
    // THE REFLECTION CHECK. The 400 body travels back to the client, so a message
    // that echoed the value would let an attacker place arbitrary text in a
    // response from this origin.
    const state = valid();
    (state.projects[0] as { fundingSource: unknown }).fundingSource = '<script>alert(1)</script>';
    (state.projects[0] as { name: unknown }).name = 42;

    const errors = errorsFrom(state).join('\n');
    expect(errors).toContain('projects[0].fundingSource');
    expect(errors).toContain('projects[0].name');
    expect(errors).not.toContain('<script>');
    expect(errors).not.toContain('alert');
  });
});

describe('the project-name list (schema v14)', () => {
  it('accepts the seed list and an empty one', () => {
    expect(parse(valid()).ok).toBe(true);
    expect(parse({ ...valid(), projectNames: [] }).ok).toBe(true);
  });

  it('refuses a MISSING projectNames, which is a v13 tab about to erase the list', () => {
    const state = valid();
    delete (state as { projectNames?: unknown }).projectNames;
    expect(errorsFrom(state)).toContain('projectNames must be an array');
  });

  it('refuses an empty or untrimmed name -- project_name_name_trimmed', () => {
    for (const name of ['', ' Upload Hub', 'Upload Hub\t', 42]) {
      const state = { ...valid(), projectNames: [{ id: 'x', name }] };
      expect(errorsFrom(state)).toContain(
        'projectNames[0].name must be a non-empty string with no surrounding whitespace',
      );
    }
  });

  it('leaves a duplicate ignoring case to the index, as it leaves every cross-row rule', () => {
    const state = {
      ...valid(),
      projectNames: [
        { id: 'a', name: 'Upload Hub' },
        { id: 'b', name: 'upload hub' },
      ],
    };
    expect(parse(state).ok).toBe(true);
  });
});

describe('the plan links (schema v15)', () => {
  it('accepts an empty list and a link', () => {
    expect(parse({ ...valid(), planLinks: [] }).ok).toBe(true);
    expect(parse({ ...valid(), planLinks: [{ projectId: 'p', planId: 'x' }] }).ok).toBe(true);
  });

  it('refuses a MISSING planLinks, which is a v14 tab about to erase every link', () => {
    const state = valid();
    delete (state as { planLinks?: unknown }).planLinks;
    expect(errorsFrom(state)).toContain('planLinks must be an array');
  });

  it('refuses an empty or untrimmed plan id -- plan_link_plan_id_trimmed -- with a path', () => {
    for (const planId of ['', ' x', 'x ', 42]) {
      expect(errorsFrom({ ...valid(), planLinks: [{ projectId: 'p', planId }] })).toContain(
        'planLinks[0].planId must be a non-empty string with no surrounding whitespace',
      );
    }
    expect(errorsFrom({ ...valid(), planLinks: [{ projectId: 1, planId: 'x' }] })).toContain(
      'planLinks[0].projectId must be a string',
    );
  });
});

describe('the tag rules (schema v15)', () => {
  it('accepts an empty list, a name and null', () => {
    expect(parse({ ...valid(), tagRules: [] }).ok).toBe(true);
    expect(
      parse({
        ...valid(),
        tagRules: [
          { tag: 'a', projectName: 'X' },
          { tag: 'b', projectName: null },
        ],
      }).ok,
    ).toBe(true);
  });

  it('refuses a MISSING tagRules, which is a v14 tab about to erase every ruling', () => {
    const state = valid();
    delete (state as { tagRules?: unknown }).tagRules;
    expect(errorsFrom(state)).toContain('tagRules must be an array');
  });

  it('refuses an empty or untrimmed tag and name, with a path', () => {
    for (const tag of ['', ' x', 'x ', 42]) {
      expect(errorsFrom({ ...valid(), tagRules: [{ tag, projectName: null }] })).toContain(
        'tagRules[0].tag must be a non-empty string with no surrounding whitespace',
      );
    }
    for (const projectName of ['', ' x', 'x ', 42, undefined]) {
      expect(errorsFrom({ ...valid(), tagRules: [{ tag: 't', projectName }] })).toContain(
        'tagRules[0].projectName must be null or a non-empty string with no surrounding whitespace',
      );
    }
  });
});

describe('the delivery settings (schema v16)', () => {
  it('accepts a positive finite factor and an empty or filled archive', () => {
    expect(parse({ ...valid(), deliveryConfig: { mdPerSp: 0.8 } }).ok).toBe(true);
    expect(parse({ ...valid(), burnArchive: [] }).ok).toBe(true);
    expect(parse({ ...valid(), burnArchive: [{ projectName: 'Lumen' }] }).ok).toBe(true);
  });

  it('refuses a MISSING deliveryConfig or burnArchive, which is a v15 tab about to erase them', () => {
    const noConfig = valid();
    delete (noConfig as { deliveryConfig?: unknown }).deliveryConfig;
    expect(errorsFrom(noConfig)).toContain('deliveryConfig must be an object');
    const noArchive = valid();
    delete (noArchive as { burnArchive?: unknown }).burnArchive;
    expect(errorsFrom(noArchive)).toContain('burnArchive must be an array');
  });

  it('refuses a factor the CHECK would refuse -- 0, negative, NaN, Infinity -- with a path', () => {
    for (const mdPerSp of [0, -1, Number.NaN, Infinity, '1']) {
      expect(errorsFrom({ ...valid(), deliveryConfig: { mdPerSp } })).toContain(
        'deliveryConfig.mdPerSp must be a finite number > 0',
      );
    }
  });

  it('refuses an empty or untrimmed archived name, with a path', () => {
    for (const projectName of ['', ' x', 'x ', 42]) {
      expect(errorsFrom({ ...valid(), burnArchive: [{ projectName }] })).toContain(
        'burnArchive[0].projectName must be a non-empty string with no surrounding whitespace',
      );
    }
  });
});
