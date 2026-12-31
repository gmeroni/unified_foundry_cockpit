// db/pg.ts's Neon driver path, run against a scripted fake of
// `@neondatabase/serverless` so the refusals and the transaction bookkeeping can
// be asserted without a network.
//
// What the real-Postgres suites cannot show, because PGlite is always
// configured correctly: the three startup refusals (a Postgres whose defaults
// would silently corrupt money or dates), a ROLLBACK that itself fails (the
// connection must be destroyed, not returned to the pool), and the batch-size
// check that stops a driver swallowing a statement.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Call {
  text: string;
}

const state = vi.hoisted(() => ({
  settings: {} as Record<string, string>,
  failOn: null as null | ((text: string) => Error | null),
  statements: [] as string[],
  released: [] as Array<Error | undefined>,
  ended: 0,
  poolErrorHandler: null as null | ((e: Error) => void),
  batchResults: null as null | number,
  dateProbe: '2026-01-31' as unknown,
}));

const SHOW = /^SHOW (\w+)$/i;

function answer(text: string): { rows: unknown[] } | { rows: unknown[] }[] {
  state.statements.push(text);
  const fail = state.failOn?.(text);
  if (fail) throw fail;
  if (text === "SELECT 1 AS one;\nSELECT DATE '2026-01-31' AS d") {
    return [{ rows: [{ one: 1 }] }, { rows: [{ d: state.dateProbe }] }];
  }
  if (text === "SELECT DATE '2026-01-31' AS d") return { rows: [{ d: state.dateProbe }] };
  const show = SHOW.exec(text.trim());
  if (show) {
    const key = show[1]!;
    return { rows: [{ [key]: state.settings[key.toLowerCase()] }] };
  }
  if (state.batchResults !== null && text.includes(';\n')) {
    return Array.from({ length: state.batchResults }, () => ({ rows: [] }));
  }
  return { rows: [] };
}

vi.mock('@neondatabase/serverless', () => {
  const client = {
    query: async (q: { text: string }) => answer(q.text),
    release: (e?: Error) => {
      state.released.push(e);
    },
  };
  class Pool {
    constructor(_config: unknown) {}
    on(event: string, handler: (e: Error) => void) {
      if (event === 'error') state.poolErrorHandler = handler;
    }
    query(q: { text: string }) {
      return Promise.resolve(answer(q.text));
    }
    connect() {
      return Promise.resolve(client);
    }
    end() {
      state.ended += 1;
      return Promise.resolve();
    }
  }
  return { Pool, types: { getTypeParser: () => (v: string) => v } };
});

const URL = 'postgres://u:p@db.example.test/app?sslmode=require';

beforeEach(() => {
  state.settings = {
    extra_float_digits: '3',
    default_transaction_isolation: 'read committed',
    datestyle: 'ISO, MDY',
  };
  state.failOn = null;
  state.statements = [];
  state.released = [];
  state.ended = 0;
  state.poolErrorHandler = null;
  state.batchResults = null;
  state.dateProbe = '2026-01-31';
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function open() {
  const { openDb } = await import('./pg');
  const db = await openDb({ databaseUrl: URL });
  state.statements = [];
  state.released = [];
  return db;
}

describe('openDb against a Postgres with the wrong defaults', () => {
  it('refuses extra_float_digits < 1 (stored doubles would be re-rounded) and closes the pool', async () => {
    state.settings['extra_float_digits'] = '0';
    await expect(open()).rejects.toThrow(/extra_float_digits = 0.*must be >= 1/s);
    expect(state.ended).toBe(1);
  });

  it('refuses an unreadable extra_float_digits instead of assuming it is fine', async () => {
    delete state.settings['extra_float_digits'];
    await expect(open()).rejects.toThrow(/extra_float_digits/);
  });

  it('refuses a non-read-committed default isolation, naming the level', async () => {
    state.settings['default_transaction_isolation'] = 'serializable';
    await expect(open()).rejects.toThrow(
      /defaults transactions to 'serializable'.*read committed/s,
    );
    expect(state.ended).toBe(1);
  });

  it('refuses a DateStyle that is not ISO (a Work Order term would not read back as YYYY-MM-DD)', async () => {
    state.settings['datestyle'] = 'SQL, DMY';
    await expect(open()).rejects.toThrow(/renders dates as 'SQL, DMY'/);
    expect(state.ended).toBe(1);
  });

  it('refuses a driver that hands dates back as Date objects', async () => {
    state.dateProbe = new Date('2026-01-31T00:00:00Z');
    await expect(open()).rejects.toThrow(/returned a date as a Date object in a single query/);
    expect(state.ended).toBe(1);
  });

  it('refuses an unreadable DateStyle', async () => {
    delete state.settings['datestyle'];
    await expect(open()).rejects.toThrow(/renders dates as 'unknown'/);
  });

  it('refuses a non-local URL that allows an unencrypted connection, before any connection', async () => {
    const { openDb } = await import('./pg');
    await expect(
      openDb({ databaseUrl: 'postgres://u:p@db.example.test/app?sslmode=disable' }),
    ).rejects.toThrow(/sslmode=disable.*non-local/s);
    expect(state.statements).toEqual([]);
  });
});

describe('the Neon transaction wrapper', () => {
  it('commits on success and hands the connection back clean', async () => {
    const db = await open();
    state.statements = [];
    await expect(db.transact(async (tx) => tx.query('SELECT 1'))).resolves.toEqual([]);
    expect(state.statements).toEqual(['BEGIN', 'SELECT 1', 'COMMIT']);
    expect(state.released).toEqual([undefined]);
  });

  it('rolls back and rethrows the ORIGINAL error when the body throws', async () => {
    const db = await open();
    state.statements = [];
    const boom = new Error('constraint violated');
    await expect(
      db.transact(async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(state.statements).toEqual(['BEGIN', 'ROLLBACK']);
    expect(state.released).toEqual([undefined]);
  });

  it('DESTROYS the connection when the rollback itself fails, and still rethrows the original error', async () => {
    const db = await open();
    state.statements = [];
    const rollbackFailure = new Error('connection reset');
    state.failOn = (t) => (t === 'ROLLBACK' ? rollbackFailure : null);
    const boom = new Error('body failed');
    await expect(
      db.transact(async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
    // `release(err)` with an error is what tells pg to discard the client
    // instead of returning a half-open transaction to the pool.
    expect(state.released).toEqual([rollbackFailure]);
  });

  it('a failing COMMIT is rolled back and surfaces', async () => {
    const db = await open();
    state.statements = [];
    const commitFailure = new Error('serialization failure');
    state.failOn = (t) => (t === 'COMMIT' ? commitFailure : null);
    await expect(db.transact(async () => 'x')).rejects.toBe(commitFailure);
    expect(state.statements).toEqual(['BEGIN', 'COMMIT', 'ROLLBACK']);
  });
});

describe('batch', () => {
  it('returns [] for no statements without touching the database', async () => {
    const db = await open();
    state.statements = [];
    expect(await db.batch([])).toEqual([]);
    expect(state.statements).toEqual([]);
  });

  it('refuses a driver that answers a different number of results than statements', async () => {
    const db = await open();
    state.batchResults = 1;
    await expect(db.batch(['SELECT 1', 'SELECT 2'])).rejects.toThrow(
      'batch: sent 2 statements, got 1 results',
    );
  });

  it("returns each statement's rows when the counts agree", async () => {
    const db = await open();
    state.batchResults = 2;
    expect(await db.batch(['SELECT 1', 'SELECT 2'])).toEqual([[], []]);
  });
});

describe('pool lifecycle', () => {
  it('logs an idle-client error instead of crashing the process', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await open();
    expect(state.poolErrorHandler).not.toBeNull();
    state.poolErrorHandler!(new Error('terminating connection due to administrator command'));
    expect(log).toHaveBeenCalledWith(
      '[state] idle Postgres client error: terminating connection due to administrator command',
    );
  });

  it('close() ends the pool', async () => {
    const db = await open();
    await db.close();
    expect(state.ended).toBe(1);
  });
});

export type { Call };
