// validation.ts had no test file. It is the gate every migrated / imported
// payload passes through, so both what it CHECKS and what it lets through are
// pinned — the gaps are labelled, not fixed.
//
// `validateFte` was dead code until slice 3 — exported, never called, while
// validateAppState element-checked no allocation or estimate cell. It is now the
// check behind both sparse collections; the tests below describe it and prove it
// is wired in.

import { describe, expect, it } from 'vitest';
import { isRecord, validateAppState, validateFte, validateMoney } from './validation';
import { seedState } from './seed';
import { APP_STATE_COLLECTIONS } from '@/domain/generated';
import { SOW_OWNER_MAX_LENGTH } from '@/domain/sowFields';

/** A plain-object clone of a valid seed, as if freshly JSON-parsed. */
const rawSeed = (): Record<string, unknown> =>
  JSON.parse(JSON.stringify(seedState())) as Record<string, unknown>;

/** The single error string a targeted mutation is expected to produce. */
const errs = (mutate: (raw: Record<string, unknown>) => void): string[] => {
  const raw = rawSeed();
  mutate(raw);
  return validateAppState(raw).errors;
};

describe('isRecord', () => {
  it('accepts plain objects only', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
  });

  it('rejects null, arrays and primitives', () => {
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord([1, 2])).toBe(false);
    expect(isRecord('x')).toBe(false);
    expect(isRecord(0)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord(true)).toBe(false);
  });

  it('accepts non-plain objects too (known looseness)', () => {
    // A Map / Date / class instance passes. Harmless for JSON-parsed input, which
    // is the only thing that reaches it.
    expect(isRecord(new Map())).toBe(true);
    expect(isRecord(new Date())).toBe(true);
  });
});

describe('validateFte — DEAD CODE, described not enforced', () => {
  it('accepts a finite number >= 0, including fractional and zero', () => {
    expect(validateFte(0)).toBe(true);
    expect(validateFte(1)).toBe(true);
    expect(validateFte(0.5)).toBe(true);
    expect(validateFte(0.05)).toBe(true);
    expect(validateFte(100)).toBe(true);
  });

  it('rejects negatives, non-finite values and non-numbers', () => {
    expect(validateFte(-0.1)).toBe(false);
    expect(validateFte(-1)).toBe(false);
    expect(validateFte(NaN)).toBe(false);
    expect(validateFte(Infinity)).toBe(false);
    expect(validateFte(-Infinity)).toBe(false);
    expect(validateFte('1')).toBe(false);
    expect(validateFte(null)).toBe(false);
    expect(validateFte(undefined)).toBe(false);
    expect(validateFte({})).toBe(false);
    expect(validateFte([1])).toBe(false);
    expect(validateFte(true)).toBe(false);
  });

  it('accepts -0 (=== 0 in JS)', () => {
    expect(validateFte(-0)).toBe(true);
  });

  it('IS wired into validateAppState: garbage FTE cells are rejected', () => {
    // The gap validateFte was written for, now closed. Until slice 3 this
    // payload validated clean and the engine silently produced NaN money.
    const raw = rawSeed();
    raw.allocations = [{ resourceId: 'r1', weekKey: '2026-07-W1', fte: -5 }];
    raw.estimates = [{ rowId: 'row1', monthKey: '2026-07', fte: 'lots' }];
    const result = validateAppState(raw);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      'allocations[0].fte must be a finite number >= 0',
      'estimates[0].fte must be a finite number >= 0',
    ]);
  });

  it('rejects a cell whose key fields are the wrong type', () => {
    expect(errs((raw) => (raw.estimates = [{ rowId: null, monthKey: '2026-07', fte: 1 }]))).toEqual(
      ['estimates[0].rowId must be a string'],
    );
  });

  it('still accepts a well-formed sparse cell', () => {
    expect(
      errs((raw) => (raw.estimates = [{ rowId: 'row1', monthKey: '2026-07', fte: 0.5 }])),
    ).toEqual([]);
  });
});

describe('validateMoney', () => {
  it('accepts a finite number >= 0', () => {
    expect(validateMoney(0)).toBe(true);
    expect(validateMoney(833)).toBe(true);
    expect(validateMoney(0.5)).toBe(true);
  });

  it('rejects negatives, non-finite values and non-numbers', () => {
    expect(validateMoney(-1)).toBe(false);
    expect(validateMoney(NaN)).toBe(false);
    expect(validateMoney(Infinity)).toBe(false);
    expect(validateMoney('833')).toBe(false);
    expect(validateMoney(null)).toBe(false);
    expect(validateMoney(undefined)).toBe(false);
  });
});

describe('validateAppState — the happy path', () => {
  it('accepts the seed with no errors', () => {
    const result = validateAppState(seedState());
    expect(result).toEqual({ ok: true, errors: [] });
  });

  it('accepts a JSON round-trip of the seed', () => {
    expect(validateAppState(rawSeed())).toEqual({ ok: true, errors: [] });
  });
});

describe('validateAppState — root and top-level shape', () => {
  it('a non-object root short-circuits with exactly one error', () => {
    for (const bad of [null, undefined, 'x', 42, true, []]) {
      expect(validateAppState(bad)).toEqual({ ok: false, errors: ['root is not an object'] });
    }
  });

  it('schemaVersion must be a finite number', () => {
    expect(errs((r) => delete r.schemaVersion)).toContain('schemaVersion must be a number');
    expect(errs((r) => (r.schemaVersion = '9'))).toContain('schemaVersion must be a number');
    expect(errs((r) => (r.schemaVersion = NaN))).toContain('schemaVersion must be a number');
  });

  it('period.months must be a length-3 string array', () => {
    const msg = 'period.months must be a length-3 string array';
    expect(errs((r) => delete r.period)).toContain(msg);
    expect(errs((r) => (r.period = {}))).toContain(msg);
    expect(errs((r) => (r.period = { months: ['2026-07', '2026-08'] }))).toContain(msg);
    expect(errs((r) => (r.period = { months: ['a', 'b', 'c', 'd'] }))).toContain(msg);
    expect(errs((r) => (r.period = { months: ['2026-07', '2026-08', 9] }))).toContain(msg);
    // Only length and element type are checked — 'nope' passes as a month key.
    expect(errs((r) => (r.period = { months: ['nope', 'nope', 'nope'] }))).toEqual([]);
  });

  it('estimateMonths must be a non-empty string array', () => {
    const msg = 'estimateMonths must be a non-empty string array';
    expect(errs((r) => delete r.estimateMonths)).toContain(msg);
    expect(errs((r) => (r.estimateMonths = []))).toContain(msg);
    expect(errs((r) => (r.estimateMonths = ['2026-07', 7]))).toContain(msg);
  });

  // Both loops below walk APP_STATE_COLLECTIONS rather than a hand-written list.
  // They were two separate copies of the same eight names, so a collection added
  // to the schema was a collection these tests silently stopped covering.
  it('each collection must be an array', () => {
    for (const key of APP_STATE_COLLECTIONS) {
      expect(errs((r) => delete r[key])).toContain(`${key} must be an array`);
      expect(errs((r) => (r[key] = {}))).toContain(`${key} must be an array`);
    }
  });

  it('an EMPTY collection is valid — emptiness is never an error', () => {
    expect(
      errs((r) => {
        for (const key of APP_STATE_COLLECTIONS) r[key] = [];
      }),
    ).toEqual([]);
  });
});

/**
 * scripts/gen-types.mjs's header claims this file already does this. It did not:
 * APP_STATE_COLLECTIONS appeared in no test at all, so adding a table to
 * db/schema.sql and forgetting the one line in that script's COLLECTION_TABLES
 * map was SILENT — db/wire.ts's total Record compiled, validateAppState's loop
 * skipped the collection, parseSnapshot skipped it, and the new data reached the
 * database unvalidated by both gates.
 *
 * `estimateMonths` is excluded because it is an array but not a collection: it
 * is the cached union of the projects' own horizons, not a table.
 */
describe('APP_STATE_COLLECTIONS', () => {
  it('is exactly the array-valued keys of a real snapshot', () => {
    const arrayKeys = Object.entries(seedState())
      .filter(([, v]) => Array.isArray(v))
      .map(([k]) => k)
      .filter((k) => k !== 'estimateMonths');
    expect([...APP_STATE_COLLECTIONS].sort()).toEqual(arrayKeys.sort());
  });
});

describe('validateAppState — rateConfig', () => {
  it('must be an object', () => {
    expect(errs((r) => delete r.rateConfig)).toEqual(['rateConfig must be an object']);
  });

  it('every rate must be a finite number', () => {
    for (const key of [
      'baselineThresholdMD',
      'baselineRate',
      'flexSimpleRate',
      'flexPremiumRate',
      'newFlexSimpleRate',
      'newFlexPremiumRate',
    ]) {
      const msg = `rateConfig.${key} must be a finite number`;
      expect(errs((r) => delete (r.rateConfig as Record<string, unknown>)[key])).toContain(msg);
      expect(errs((r) => ((r.rateConfig as Record<string, unknown>)[key] = '833'))).toContain(msg);
      expect(errs((r) => ((r.rateConfig as Record<string, unknown>)[key] = Infinity))).toContain(
        msg,
      );
    }
  });

  it('currency must be a string', () => {
    expect(errs((r) => delete (r.rateConfig as Record<string, unknown>).currency)).toContain(
      'rateConfig.currency must be a string',
    );
  });

  it('a NEGATIVE rate is accepted (known gap — validateMoney is not applied here)', () => {
    expect(errs((r) => ((r.rateConfig as Record<string, unknown>).baselineRate = -833))).toEqual(
      [],
    );
  });
});

describe('validateAppState — per Work Order owner and term', () => {
  const sow = (raw: Record<string, unknown>) => (raw.sows as Array<Record<string, unknown>>)[0];

  it('accepts them absent, null, or valid', () => {
    expect(
      errs((r) => {
        delete sow(r).owner;
        delete sow(r).startDate;
        delete sow(r).endDate;
      }),
    ).toEqual([]);
    expect(
      errs((r) => Object.assign(sow(r), { owner: null, startDate: null, endDate: null })),
    ).toEqual([]);
    expect(
      errs((r) =>
        Object.assign(sow(r), {
          owner: 'Marco Bellini',
          startDate: '2026-01-01',
          endDate: '2026-01-01',
        }),
      ),
    ).toEqual([]);
  });

  it('refuses a date the calendar does not have, with a message', () => {
    expect(errs((r) => (sow(r).startDate = '2026-02-30'))).toContain(
      'sows[0].startDate must be null or a calendar date YYYY-MM-DD',
    );
    expect(errs((r) => (sow(r).endDate = 20270101))).toContain(
      'sows[0].endDate must be null or a calendar date YYYY-MM-DD',
    );
  });

  it('refuses an end before the start', () => {
    expect(
      errs((r) => Object.assign(sow(r), { startDate: '2026-06-01', endDate: '2026-05-31' })),
    ).toContain('sows[0].endDate must not be before startDate');
  });

  it('refuses an owner of the wrong type or over the limit', () => {
    const msg = `sows[0].owner must be null or a string of at most ${SOW_OWNER_MAX_LENGTH} characters`;
    expect(errs((r) => (sow(r).owner = 7))).toContain(msg);
    expect(errs((r) => (sow(r).owner = 'x'.repeat(SOW_OWNER_MAX_LENGTH + 1)))).toContain(msg);
  });
});

describe('validateAppState — per project', () => {
  const project = (raw: Record<string, unknown>) =>
    (raw.projects as Array<Record<string, unknown>>)[0];

  it('a non-object entry is reported by index and skips the rest of its checks', () => {
    expect(errs((r) => (r.projects = ['nope']))).toEqual(['projects[0] must be an object']);
  });

  it('descoped must be a boolean and description a string', () => {
    expect(errs((r) => (project(r).descoped = 'yes'))).toContain(
      'projects[0].descoped must be a boolean',
    );
    expect(errs((r) => delete project(r).description)).toContain(
      'projects[0].description must be a string',
    );
  });

  it('archived must be a boolean, and a missing one is rejected not defaulted', () => {
    // Defaulting here would let a v10 file in through the front door without
    // running the migration that gives every project the field -- so the
    // import path and the wire path would disagree about what a project is.
    const msg = 'projects[0].archived must be a boolean';
    expect(errs((r) => (project(r).archived = 'yes'))).toContain(msg);
    expect(errs((r) => delete project(r).archived)).toContain(msg);
    expect(errs((r) => (project(r).archived = true))).toEqual([]);
  });

  it('manualRank must be null or an integer >= 0, and a missing one is rejected', () => {
    // Rejected, not defaulted, for the reason `archived` gives above: the v12
    // migration is what supplies the field, and this gate must not bypass it.
    const msg = 'projects[0].manualRank must be null or an integer >= 0';
    expect(errs((r) => delete project(r).manualRank)).toContain(msg);
    expect(errs((r) => (project(r).manualRank = -1))).toContain(msg);
    expect(errs((r) => (project(r).manualRank = 0.5))).toContain(msg);
    expect(errs((r) => (project(r).manualRank = 3))).toEqual([]);
    expect(errs((r) => (project(r).manualRank = null))).toEqual([]);
  });

  it('woByQuarter must be an object of string -> string', () => {
    const msg = 'projects[0].woByQuarter must be an object of string -> string';
    expect(errs((r) => (project(r).woByQuarter = null))).toContain(msg);
    expect(errs((r) => (project(r).woByQuarter = []))).toContain(msg);
    expect(errs((r) => (project(r).woByQuarter = { 'Q3.26': 6 }))).toContain(msg);
    expect(errs((r) => (project(r).woByQuarter = {}))).not.toContain(msg);
  });

  it('fundingSource must be one of the known sources', () => {
    expect(errs((r) => (project(r).fundingSource = 'Magic Beans'))).toContain(
      'projects[0].fundingSource is invalid: Magic Beans',
    );
    expect(errs((r) => delete project(r).fundingSource)).toContain(
      'projects[0].fundingSource is invalid: undefined',
    );
    for (const src of ['EOS Core', 'EOS Growth', 'EOS Value', 'D&A']) {
      expect(errs((r) => (project(r).fundingSource = src))).toEqual([]);
    }
  });

  it('the per-project estimateMonths must be a non-empty string array', () => {
    const msg = 'projects[0].estimateMonths must be a non-empty string array';
    expect(errs((r) => (project(r).estimateMonths = []))).toContain(msg);
    expect(errs((r) => delete project(r).estimateMonths)).toContain(msg);
    expect(errs((r) => (project(r).estimateMonths = [2026]))).toContain(msg);
  });

  it('fundingSplit is null-or-object, with a known source and a pct in [0, 100]', () => {
    expect(
      errs((r) => (project(r).fundingSplit = { secondarySource: 'D&A', secondaryPct: 35 })),
    ).toEqual([]);
    expect(errs((r) => (project(r).fundingSplit = 'half'))).toContain(
      'projects[0].fundingSplit must be null or an object',
    );
    expect(
      errs((r) => (project(r).fundingSplit = { secondarySource: 'Nope', secondaryPct: 35 })),
    ).toContain('projects[0].fundingSplit.secondarySource is invalid: Nope');
    const pctMsg = 'projects[0].fundingSplit.secondaryPct must be a number in [0, 100]';
    for (const pct of [-1, 101, '35', NaN, undefined]) {
      expect(
        errs((r) => (project(r).fundingSplit = { secondarySource: 'D&A', secondaryPct: pct })),
      ).toContain(pctMsg);
    }
    for (const pct of [0, 100]) {
      expect(
        errs((r) => (project(r).fundingSplit = { secondarySource: 'D&A', secondaryPct: pct })),
      ).toEqual([]);
    }
  });

  it('accepts a split whose secondarySource EQUALS the primary (known gap)', () => {
    // types.ts says the two "must differ"; validation does not enforce it, and the
    // UI is what prevents it. A refactor is free to keep this permissive.
    expect(
      errs((r) => {
        project(r).fundingSource = 'D&A';
        project(r).fundingSplit = { secondarySource: 'D&A', secondaryPct: 50 };
      }),
    ).toEqual([]);
  });

  it('clientEstimate must be null or a finite number >= 0', () => {
    const msg = 'projects[0].clientEstimate must be null or a finite number >= 0';
    expect(errs((r) => (project(r).clientEstimate = null))).toEqual([]);
    expect(errs((r) => (project(r).clientEstimate = 0))).toEqual([]);
    expect(errs((r) => (project(r).clientEstimate = 100_000))).toEqual([]);
    expect(errs((r) => (project(r).clientEstimate = -1))).toContain(msg);
    expect(errs((r) => (project(r).clientEstimate = '100000'))).toContain(msg);
    // undefined is NOT null, so a missing key is an error.
    expect(errs((r) => delete project(r).clientEstimate)).toContain(msg);
  });

  it('creditWo must be null or a string, and is not checked against the WO list', () => {
    const msg = 'projects[0].creditWo must be null or a string (WO code)';
    expect(errs((r) => (project(r).creditWo = null))).toEqual([]);
    expect(errs((r) => (project(r).creditWo = 'WOZZ'))).toEqual([]); // no such WO — allowed
    expect(errs((r) => (project(r).creditWo = 6))).toContain(msg);
    expect(errs((r) => delete project(r).creditWo)).toContain(msg);
  });

  it('reports EVERY bad project, by index, and accumulates all errors', () => {
    const result = validateAppState(
      (() => {
        const raw = rawSeed();
        const ps = raw.projects as Array<Record<string, unknown>>;
        ps[0].descoped = 'yes';
        ps[1].fundingSource = 'Nope';
        ps[2].clientEstimate = -5;
        return raw;
      })(),
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      'projects[0].descoped must be a boolean',
      'projects[1].fundingSource is invalid: Nope',
      'projects[2].clientEstimate must be null or a finite number >= 0',
    ]);
  });
});

describe('validateAppState — per estimate row', () => {
  const row = (raw: Record<string, unknown>) =>
    (raw.estimateRows as Array<Record<string, unknown>>)[0];

  it('a non-object entry is reported by index', () => {
    expect(errs((r) => (r.estimateRows = [42]))).toEqual(['estimateRows[0] must be an object']);
  });

  it('rateOverride must be null or a finite number >= 0', () => {
    const msg = 'estimateRows[0].rateOverride must be null or a finite number >= 0';
    expect(errs((r) => (row(r).rateOverride = null))).toEqual([]);
    expect(errs((r) => (row(r).rateOverride = 0))).toEqual([]);
    expect(errs((r) => (row(r).rateOverride = 950))).toEqual([]);
    expect(errs((r) => (row(r).rateOverride = -1))).toContain(msg);
    expect(errs((r) => (row(r).rateOverride = '950'))).toContain(msg);
    expect(errs((r) => delete row(r).rateOverride)).toContain(msg);
  });

  it('does NOT check projectId / skillProfileId references (known gap)', () => {
    // No referential integrity anywhere in validateAppState: a row can point at a
    // project that does not exist, and an estimate at a row that does not exist.
    expect(errs((r) => (row(r).projectId = 'does-not-exist'))).toEqual([]);
    expect(errs((r) => (row(r).skillProfileId = 'does-not-exist'))).toEqual([]);
  });
});

describe('validateAppState — never throws, whatever it is handed', () => {
  it('survives hostile payloads', () => {
    const hostile: unknown[] = [
      { schemaVersion: 9 },
      { schemaVersion: 9, projects: [null, undefined, 0, [], 'x'] },
      { schemaVersion: 9, estimateRows: [null] },
      { schemaVersion: 9, rateConfig: [] },
      { schemaVersion: 9, period: { months: null } },
      Object.create(null) as Record<string, unknown>,
    ];
    for (const payload of hostile) {
      expect(() => validateAppState(payload)).not.toThrow();
      expect(validateAppState(payload).ok).toBe(false);
    }
  });

  it('ok is exactly "no errors"', () => {
    const bad = validateAppState({ schemaVersion: 9 });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBeGreaterThan(0);
    expect(validateAppState(seedState())).toEqual({ ok: true, errors: [] });
  });
});

describe('validateAppState — the project-name list', () => {
  const names = (raw: Record<string, unknown>) =>
    raw.projectNames as Array<Record<string, unknown>>;

  it('accepts the seed list and an empty one', () => {
    expect(errs(() => {})).toEqual([]);
    expect(errs((r) => (r.projectNames = []))).toEqual([]);
  });

  it('refuses an empty or untrimmed name, with a message', () => {
    expect(errs((r) => (names(r)[0]!.name = '  '))).toContain(
      'projectNames[0].name must be a non-empty string',
    );
    expect(errs((r) => (names(r)[0]!.name = 'Upload Hub '))).toContain(
      'projectNames[0].name must not start or end with whitespace',
    );
  });

  it('refuses the same name twice IGNORING CASE, naming both entries', () => {
    expect(
      errs((r) => {
        r.projectNames = [
          { id: 'a', name: 'Upload Hub' },
          { id: 'b', name: 'Other' },
          { id: 'c', name: 'UPLOAD hub' },
        ];
      }),
    ).toContain('projectNames[2].name repeats projectNames[0].name, ignoring case');
  });
});

describe('validateAppState — the plan links', () => {
  const first = (raw: Record<string, unknown>) => (raw.projects as Array<{ id: string }>)[0]!.id;

  it('accepts none and a valid one', () => {
    expect(errs(() => {})).toEqual([]);
    expect(errs((r) => (r.planLinks = [{ projectId: first(r), planId: 'p1' }]))).toEqual([]);
  });

  it('refuses a bad shape, with paths', () => {
    expect(
      errs(
        (r) =>
          (r.planLinks = [
            { projectId: 1, planId: '' },
            { projectId: 'x', planId: ' a' },
          ]),
      ),
    ).toEqual(
      expect.arrayContaining([
        'planLinks[0].projectId must be a string',
        'planLinks[0].planId must be a non-empty string',
        'planLinks[1].planId must not start or end with whitespace',
      ]),
    );
  });

  it('refuses a link to a project that is not in the file -- it would 400 every save', () => {
    expect(errs((r) => (r.planLinks = [{ projectId: 'ghost', planId: 'p' }]))).toEqual([
      'planLinks[0].projectId names a project that is not in this file',
    ]);
  });

  it('refuses the same pair twice, and accepts one plan on two projects', () => {
    const two = (r: Record<string, unknown>) => (r.projects as Array<{ id: string }>)[1]!.id;
    expect(
      errs((r) => {
        const l = { projectId: first(r), planId: 'p' };
        r.planLinks = [l, { ...l }];
      }),
    ).toEqual(['planLinks[1] repeats planLinks[0]']);
    expect(
      errs((r) => {
        r.planLinks = [
          { projectId: first(r), planId: 'p' },
          { projectId: two(r), planId: 'p' },
        ];
      }),
    ).toEqual([]);
  });
});

describe('validateAppState — the tag rules', () => {
  it('accepts none, a name and null', () => {
    expect(errs(() => {})).toEqual([]);
    expect(
      errs(
        (r) =>
          (r.tagRules = [
            { tag: 'PMO/SM', projectName: 'Lumen' },
            { tag: 'Admin', projectName: null },
          ]),
      ),
    ).toEqual([]);
  });

  it('refuses a bad shape, with paths', () => {
    expect(
      errs(
        (r) =>
          (r.tagRules = [
            { tag: '', projectName: null },
            { tag: ' a', projectName: '' },
            { tag: 'a  b', projectName: ' x' },
            { tag: 1, projectName: 2 },
          ]),
      ),
    ).toEqual(
      expect.arrayContaining([
        'tagRules[0].tag must be a non-empty string',
        'tagRules[1].tag must not start or end with whitespace',
        'tagRules[1].projectName must be null or a non-empty string',
        'tagRules[2].tag must not contain runs of whitespace',
        'tagRules[2].projectName must not start or end with whitespace',
        'tagRules[3].tag must be a non-empty string',
        'tagRules[3].projectName must be null or a non-empty string',
      ]),
    );
  });

  it('refuses two rules for one tag, ignoring case', () => {
    expect(
      errs(
        (r) =>
          (r.tagRules = [
            { tag: 'PMO/SM', projectName: null },
            { tag: 'pmo/sm', projectName: 'X' },
          ]),
      ),
    ).toEqual(['tagRules[1].tag repeats tagRules[0].tag, ignoring case']);
  });
});

describe('validateAppState — the delivery factor', () => {
  it('accepts a positive finite factor', () => {
    expect(errs((r) => (r.deliveryConfig = { mdPerSp: 0.8 }))).toEqual([]);
  });

  it('refuses a missing object and zero, negative, NaN, Infinity and non-number factors', () => {
    expect(errs((r) => delete r.deliveryConfig)).toEqual(['deliveryConfig must be an object']);
    for (const bad of [0, -1, Number.NaN, Infinity, '1', null]) {
      expect(errs((r) => (r.deliveryConfig = { mdPerSp: bad }))).toEqual([
        'deliveryConfig.mdPerSp must be a finite number > 0',
      ]);
    }
  });
});

describe('validateAppState — the burn archive', () => {
  it('accepts none and clean names', () => {
    expect(errs((r) => (r.burnArchive = [{ projectName: 'A' }, { projectName: 'B C' }]))).toEqual(
      [],
    );
  });

  it('refuses a bad shape, with paths', () => {
    expect(
      errs(
        (r) =>
          (r.burnArchive = [
            { projectName: '' },
            { projectName: ' a' },
            { projectName: 'a  b' },
            {},
          ]),
      ),
    ).toEqual(
      expect.arrayContaining([
        'burnArchive[0].projectName must be a non-empty string',
        'burnArchive[1].projectName must not start or end with whitespace',
        'burnArchive[2].projectName must not contain runs of whitespace',
        'burnArchive[3].projectName must be a non-empty string',
      ]),
    );
  });

  it('refuses one name twice, ignoring case', () => {
    expect(
      errs((r) => (r.burnArchive = [{ projectName: 'Lumen' }, { projectName: 'LUMEN' }])),
    ).toEqual(['burnArchive[1].projectName repeats burnArchive[0].projectName, ignoring case']);
  });
});
