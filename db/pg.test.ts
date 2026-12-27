// The driver contract, asserted rather than assumed.
//
// Everything above db/pg.ts is written against `Queryable` and cannot see which
// driver answered. That is what makes the Neon path a one-variable change -- and
// it is also what would let a wrong assumption about the driver travel a long
// way before anything looked wrong. These are the assumptions:
//
//   * `double precision` is stored in 8 bytes. This is THE dangerous line of the
//     Postgres schema: `real` is a 4-byte single, it accepts every value
//     `double precision` does, and it silently re-rounds all of them. The check
//     below asks the server for the stored width instead of trusting the DDL.
//   * `batch` returns one row array per statement, in order. The snapshot
//     assembler indexes into that array positionally.
//   * `transact` rolls back on a throw.
//
// One migrated database for the file. Nothing here writes anything a later test
// reads, and booting PGlite is the expensive part by two orders of magnitude.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  assertTlsUrl,
  connect,
  DATA_DIR_LOCK_FILE,
  DataDirLockedError,
  DB_DIR,
  openDb,
  openMemoryDb,
  type PgDatabase,
} from './pg.ts';

let db: PgDatabase;

beforeAll(async () => {
  db = await openMemoryDb();
});

afterAll(async () => {
  await db.close();
});

describe('double precision is an 8-byte IEEE double', () => {
  it('stores 8 bytes per value, as the server reports it', async () => {
    // A single row through the real write path's column type, then ask Postgres
    // how wide the stored datum actually is. `real` answers 4 here.
    await db.script(`
      INSERT INTO rate_config (id, currency, baseline_threshold_md, baseline_rate,
        flex_simple_rate, flex_premium_rate, new_flex_simple_rate, new_flex_premium_rate)
      VALUES (1, 'EUR', 420, 833, 520, 1120, 395, 840);
    `);
    const [row] = await db.query<{ width: number; type: string }>(
      `SELECT pg_column_size(baseline_rate) AS width, pg_typeof(baseline_rate)::text AS type
         FROM rate_config WHERE id = 1`,
    );
    expect(row).toEqual({ width: 8, type: 'double precision' });
  });

  it('would have lost value in a `real` column, so the type is load-bearing', async () => {
    // Not a test of our schema -- a test of the claim the schema rests on. If
    // `real` were harmless, `double precision` would be a preference.
    const [row] = await db.query<{ as_real: number; as_double: number; width: number }>(
      `SELECT 0.1::real::double precision AS as_real,
              0.1::double precision       AS as_double,
              pg_column_size(0.1::real)   AS width`,
    );
    expect(row!.width).toBe(4);
    expect(row!.as_double).toBe(0.1);
    expect(row!.as_real).not.toBe(0.1);
  });

  it('would round-trip WRONGLY if the server rendered fewer digits', async () => {
    // Why openDb asserts extra_float_digits >= 1. float8 crosses the wire as
    // TEXT, so exactness depends on the server emitting the shortest string that
    // parses back to the same bits -- which it stops doing at 0. This is the
    // failure the assertion prevents, demonstrated rather than described: one
    // `ALTER ROLE ... SET extra_float_digits = 0` on a Neon branch re-rounds
    // every euro in the store, and nothing else in this repo would notice.
    const exact = async (): Promise<number | undefined> =>
      (await db.query<{ v: number }>("SELECT '833.0000000000001'::double precision AS v"))[0]?.v;

    expect(await exact()).toBe(833.0000000000001);
    await db.script('SET extra_float_digits = 0');
    try {
      expect(await exact()).toBe(833);
    } finally {
      await db.script('SET extra_float_digits = 1');
    }
    expect(await exact()).toBe(833.0000000000001);
  });

  it('round-trips a double through a bound array parameter without rounding', async () => {
    // Rows reach the store as `unnest($n::double precision[])`, which means every
    // number is serialised to text and parsed back. Both directions use the
    // shortest round-tripping representation, so this is exact -- and these are
    // the values that prove it rather than merely suggest it.
    const values = [0.1 + 0.2, 1 / 3, 5e-324, 1.7976931348623157e308, 2.2250738585072014e-308, 833];
    const rows = await db.query<{ v: number }>(
      'SELECT v FROM unnest($1::double precision[]) WITH ORDINALITY AS t(v, n) ORDER BY n',
      [values],
    );
    expect(rows.map((r) => r.v)).toHaveLength(values.length);
    expect(values.every((v, i) => Object.is(v, rows[i]!.v))).toBe(true);
  });
});

describe('the Queryable contract', () => {
  it('returns one row array per batched statement, in order', async () => {
    const results = await db.batch([
      "SELECT 'first' AS which",
      'SELECT name FROM funding_source ORDER BY seq',
      "SELECT 'last' AS which",
    ]);
    expect(results).toHaveLength(3);
    expect(results[0]).toEqual([{ which: 'first' }]);
    expect(results[1]).toHaveLength(4);
    expect(results[2]).toEqual([{ which: 'last' }]);
  });

  it('rolls a transaction back on a throw', async () => {
    await expect(
      db.transact(async (tx) => {
        await tx.query('INSERT INTO funding_source (name, seq) VALUES ($1, $2)', ['ghost', 98]);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.query("SELECT 1 FROM funding_source WHERE name = 'ghost'")).toEqual([]);
  });

  it('applies the migration chain on open, and records it', async () => {
    const rows = await db.query<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id');
    expect(rows.map((r) => r.id)).toContain('0001_initial_schema');
  });

  it('opens an unmigrated database when asked for one', async () => {
    // The one test that needs its own instance: `connect` is `openDb` without
    // the migrations, and db/schemaParity.test.ts is built on it holding.
    const blank = await connect();
    const tables = await blank.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
    );
    expect(tables).toEqual([]);
    await blank.close();
  });
});

// ---------------------------------------------------------------------------
// One opener per PGlite directory
// ---------------------------------------------------------------------------
//
// PGlite does not lock its storage directory, so db/pg.ts does. The hazard, and
// the reason it is a lock rather than a sentence in a README, is measured in
// that file's header: two openers of one directory became two independent
// databases that lost each other's writes, in one process, silently.
//
// TESTED AT THIS LAYER RATHER THAN THROUGH StateStore, and the reason is a
// specific regression this pins shut. A script can reach a `pglite:<dir>`
// target through `openDb`, never through the store. A suite that only drove
// `StateStore.open` would stay green if the lock were moved up into the store,
// while such a script quietly regained the ability to write into a directory a dev server was already serving from.
//
// THE LOCKFILE IS THE FIXTURE. A second live PGlite instance is not needed to
// test the refusal, and using one would cost a second WASM boot to reach the
// same branch: what a foreign opener looks like from here is exactly a lockfile
// naming a pid, so these plant one. That also makes each branch reachable
// deterministically -- a live pid, a dead pid, a foreign host, an unreadable
// record -- rather than by winning a race.
//
// A REAL SECOND PROCESS IS TESTED; THE SIMULTANEOUS-START RACE IS NOT. The
// distinction is the whole of what this file does and does not claim, and the
// first draft got it wrong -- it argued that planting a lockfile substituted for
// a second process because "from in here, a second process IS a lockfile". That
// covers the CLASSIFICATION logic and nothing else. It does not cover
// `openSync(..., 'wx')` actually being atomic across processes on the
// filesystem under test, and it does not cover a real second PGlite instance
// being the holder. So `refuses a directory a second node process has open`
// below sequences it -- child opens and reports ready, parent tries -- which has
// no race in it at all and is as deterministic as the planted cases.
//
// What stays out is the SIMULTANEOUS start: two processes opening one directory
// in the same instant, which is db/pg.ts's second measurement (`unexpected data
// beyond EOF in block N of relation "base/5/1249"`). Against a stale lock that
// is the one window db/pg.ts documents as still open, so a test of it would be
// asserting behaviour the design admits it does not have -- written to be flaky,
// in a suite that gates every phase. Against a LIVE lock it is closed by the
// atomic create, and the sequenced test below is the honest way to assert that.
// The gap is the race, not the second process, and this paragraph is its record.
describe('a PGlite directory is exclusive', () => {
  const lockRecord = (
    pid: number | undefined,
    host = hostname(),
    platform = process.platform,
  ): string => `${JSON.stringify({ pid, host, platform, takenAt: new Date().toISOString() })}\n`;

  /**
   * A pid that certainly EXISTED and certainly does not now: spawn, and reap.
   *
   * Assumes the pid is not recycled between `spawnSync` returning and the probe
   * a moment later. If it ever is, the stale test fails as `expected
   * DataDirLockedError ... to be 'opened'` -- which reads like a broken reclaim
   * and is not one, so: that is the failure mode, and rerunning clears it.
   */
  const reapedPid = (): number => {
    const gone = spawnSync(process.execPath, ['-e', '']);
    expect(typeof gone.pid).toBe('number');
    return gone.pid!;
  };

  /** Open a temp dataDir holding `lock`, and report what `openDb` did with it. */
  const openWithPlantedLock = async (
    label: string,
    lock: string,
    check: (outcome: unknown, lockFile: string) => void | Promise<void>,
  ): Promise<void> => {
    const dataDir = mkdtempSync(path.join(tmpdir(), `ufrm-lock-${label}-`));
    const lockFile = path.join(dataDir, DATA_DIR_LOCK_FILE);
    writeFileSync(lockFile, lock);
    try {
      // `'opened'` rather than a rethrow, so a test that was supposed to be
      // refused reports WHAT happened instead of an unhandled rejection -- and
      // so the instance is closed either way.
      const outcome = await openDb({ dataDir }).then(
        async (opened) => {
          await opened.close();
          return 'opened';
        },
        (e: unknown) => e,
      );
      await check(outcome, lockFile);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  };

  it('refuses a directory a live process on this machine has open', async () => {
    // The case that actually happens: a second server, or a script,
    // against a directory `npm run dev` is already serving from. An idle child
    // rather than this process's own pid, because a foreign live pid is the
    // branch -- `process.pid` takes the "this process" path instead.
    const holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
    });
    try {
      expect(typeof holder.pid).toBe('number');
      await openWithPlantedLock('live', lockRecord(holder.pid), (outcome, lockFile) => {
        expect(outcome).toBeInstanceOf(DataDirLockedError);
        const message = (outcome as Error).message;
        expect(message).toContain(`pid ${holder.pid} has it open`);
        // Names the directory, which is the difference between a refusal and a
        // wall. Still there afterwards, too: a refused opener must not take the
        // lock away from the process that holds it.
        expect(message).toContain(path.dirname(lockFile));
        expect(existsSync(lockFile)).toBe(true);
      });
    } finally {
      holder.kill();
    }
  }, 60_000);

  it('refuses a directory a second node process has open', async () => {
    // The only test here with a real second PGlite instance behind the lock, and
    // the only one that exercises `openSync(..., 'wx')` across a process
    // boundary on the filesystem under test rather than within one event loop.
    // SEQUENCED, not raced: the child reports that it is holding the directory
    // before the parent tries, so there is nothing here to lose.
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ufrm-lock-child-'));
    const holderScript = path.join(dataDir, '..', `ufrm-holder-${process.pid}.mjs`);
    writeFileSync(
      holderScript,
      // Through `StateStore`, so the child is the real thing a developer runs --
      // migrations, seed and all -- rather than a bare `connect`.
      `const { StateStore } = await import(${JSON.stringify(
        pathToFileURL(path.join(DB_DIR, 'store.ts')).href,
      )});\n` +
        `await StateStore.open({ dataDir: ${JSON.stringify(dataDir)}, log: () => {} });\n` +
        `console.log('HOLDING');\n` +
        `setInterval(() => {}, 1000);\n`,
    );
    const child = spawn(process.execPath, [holderScript], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    try {
      // Bounded, and it fails with a sentence rather than by hitting the test
      // timeout: a child that dies during initdb is a different bug from a lock
      // that does not hold, and they should not look the same.
      const held = await new Promise<boolean>((resolve) => {
        let seen = '';
        const done = setTimeout(() => resolve(false), 90_000);
        child.stdout.on('data', (chunk: Buffer) => {
          seen += chunk.toString();
          if (seen.includes('HOLDING')) {
            clearTimeout(done);
            resolve(true);
          }
        });
        child.once('exit', () => {
          clearTimeout(done);
          resolve(false);
        });
      });
      expect(held, 'the child never reported holding the directory').toBe(true);

      const outcome = await openDb({ dataDir }).then(
        async (opened) => {
          await opened.close();
          return 'opened';
        },
        (e: unknown) => e,
      );
      expect(outcome).toBeInstanceOf(DataDirLockedError);
      expect((outcome as Error).message).toContain(`pid ${child.pid} has it open`);
    } finally {
      child.kill();
      rmSync(holderScript, { force: true });
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 180_000);

  it('reclaims a directory whose owner is gone, so one crash does not brick it', async () => {
    // Why the stale case is RECLAIMED and not refused: `exit` handlers do not
    // run on a signal, and nothing on the server path closes the store, so
    // Ctrl-C on `COCKPIT_PGDATA=... npm run dev` -- how a dev server is stopped
    // -- always leaves the lockfile behind. Refusing here would refuse every
    // second `npm run dev`, and a guard that fires on the happy path gets
    // deleted. db/pg.ts argues it at length, including what it costs.
    const gone = reapedPid();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await openWithPlantedLock('stale', lockRecord(gone), (outcome, lockFile) => {
        expect(outcome).toBe('opened');
        // The dead process's record is gone rather than still sitting there
        // being reclaimed by everyone who arrives. (That it was replaced by
        // OURS while the database was open is the next test -- this helper has
        // already closed it, which is what removes the lockfile.)
        expect(existsSync(lockFile)).toBe(false);
        // And it SAID so. A reclaim that happened silently would hide the one
        // thing worth knowing: if you did not stop a server, one died.
        expect(warn.mock.calls.flat().join(' ')).toContain(`pid ${gone}`);
      });
    } finally {
      warn.mockRestore();
    }
  }, 60_000);

  it('holds the directory as its own while it is open, and hands it back on close', async () => {
    // The other half of the test above, which can only assert what is left
    // AFTER close(). A lock that is never written is a lock that excludes
    // nobody; a lock that is never removed bricks the directory.
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ufrm-lock-cycle-'));
    const lockFile = path.join(dataDir, DATA_DIR_LOCK_FILE);
    try {
      const held = await openDb({ dataDir });
      expect(JSON.parse(readFileSync(lockFile, 'utf8'))).toMatchObject({
        pid: process.pid,
        host: hostname(),
      });
      await held.close();
      expect(existsSync(lockFile)).toBe(false);
      // No third open to prove the directory is reusable: with the lockfile
      // gone there is nothing left for a next opener to reclaim, and
      // db/store.test.ts already reopens a released directory and reads a
      // committed write back out of it. A fourth PGlite boot to re-derive that
      // is not free on a suite that gates every phase.
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 120_000);

  it('does not call a process it cannot signal dead, whatever errno says so', async () => {
    // THE BRANCH WHERE AN OS DETAIL DECIDES CORRECTNESS, so it is pinned rather
    // than reasoned about. `process.kill(pid, 0)` on a process this user may not
    // signal answers EPERM on Windows (pid 4, System) and on POSIX as a
    // non-root user (pid 1) -- a process that EXISTS. Had that mapping been
    // EACCES instead, or anything else unanticipated, the old
    // `code === 'EPERM'` test would have called every elevated or other-user dev
    // server's lock stale and taken the directory. It reads `!== 'ESRCH'` now,
    // so the property this asserts -- "cannot signal is not dead" -- holds
    // however the answer arrives, including as a plain success when this runs as
    // root in a container.
    //
    // The pid past int32 is the case that actually caught it: `process.kill`
    // rejects that with ERR_INVALID_ARG_TYPE, a TypeError with no errno at all,
    // and the old form reclaimed on it.
    const unsignalable = process.platform === 'win32' ? 4 : 1;
    await openWithPlantedLock('unsignalable', lockRecord(unsignalable), (outcome) => {
      expect(outcome).toBeInstanceOf(DataDirLockedError);
      expect((outcome as Error).message).toContain(`pid ${unsignalable} has it open`);
    });
    await openWithPlantedLock('beyond-int32', lockRecord(3_000_000_000), (outcome) => {
      expect(outcome).toBeInstanceOf(DataDirLockedError);
      expect((outcome as Error).message).toContain('pid 3000000000 has it open');
    });
  }, 60_000);

  it('refuses a lock recorded on another platform, since one hostname can cover two', async () => {
    // The hostname alone is not a pid namespace, and the counter-example is on
    // this repo's own platform: WSL2 defaults its hostname to the WINDOWS
    // machine name, so a dev server inside WSL holding /mnt/c/.../data/pgdata
    // and an opener on the Windows side agree on `host` and share no pids at
    // all. The WSL owner is alive; probed from Windows its pid is nobody's, and
    // a reclaim there is the two-process corruption db/pg.ts measured.
    //
    // A LIVE pid here, so the platform field is the only thing refusing it: with
    // a matching platform this record would say `live` and refuse for the wrong
    // reason, and the test would pass while proving nothing.
    await openWithPlantedLock(
      'otherplatform',
      lockRecord(process.pid, hostname(), process.platform === 'win32' ? 'linux' : 'win32'),
      (outcome) => {
        expect(outcome).toBeInstanceOf(DataDirLockedError);
        expect((outcome as Error).message).toContain('a different machine');
      },
    );
  }, 60_000);

  it('does not delete a lockfile that changed hands while it was open', async () => {
    // The failure mode the idempotence flag on the release does NOT cover, and
    // the one that leaves the directory worse than unlocked: held by somebody,
    // advertising itself as free, with every opener downstream believing the
    // advertisement.
    //
    // Two ways in, neither exotic. A human follows the `rm "<lockfile>"` three of
    // the refusal messages print while a server is running, and the next opener
    // then claims the empty slot. Or the reclaim race db/pg.ts documents runs and
    // both openers claim. Either way the first to `close()` used to unlink
    // whatever was at that path -- including a live owner's lock.
    //
    // Staged rather than raced, because the outcome is what is under test and
    // not the timing: take the lock, replace it with a live stranger's, close.
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ufrm-lock-handover-'));
    const lockFile = path.join(dataDir, DATA_DIR_LOCK_FILE);
    const stranger = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      stdio: 'ignore',
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const held = await openDb({ dataDir });
      expect(JSON.parse(readFileSync(lockFile, 'utf8'))).toMatchObject({ pid: process.pid });

      expect(typeof stranger.pid).toBe('number');
      writeFileSync(lockFile, lockRecord(stranger.pid));
      await held.close();

      // Left alone, and still the stranger's -- not merely "a file exists".
      expect(existsSync(lockFile)).toBe(true);
      expect(JSON.parse(readFileSync(lockFile, 'utf8'))).toMatchObject({ pid: stranger.pid });
      // And it said so, because something removed a live lock and whoever holds
      // the directory now does not know they are sharing it.
      expect(warn.mock.calls.flat().join(' ')).toContain('no longer this process');
    } finally {
      warn.mockRestore();
      stranger.kill();
      rmSync(dataDir, { recursive: true, force: true });
    }
  }, 120_000);

  it('refuses a dead pid that belongs to another machine, because a pid does not travel', async () => {
    // THE ONE MISREAD THAT CORRUPTS. Pid reuse can only make a dead owner look
    // ALIVE, which refuses when it could have opened -- the safe direction. The
    // dangerous direction needs a pid from a DIFFERENT pid namespace, which is
    // what a network share, a synced folder or a bind mount hands you: 4242 on
    // the machine holding this lock has nothing to do with 4242 here. And this
    // repo's own advice is `COCKPIT_PGDATA=data/pgdata`, inside a OneDrive tree.
    //
    // Dead pid AND a foreign host, so the host check is the ONLY thing standing
    // between this and a reclaim. Drop it and this test reclaims a directory a
    // live server on the other machine is writing to.
    await openWithPlantedLock(
      'foreign',
      lockRecord(reapedPid(), `${hostname()}-somewhere-else`),
      (outcome) => {
        expect(outcome).toBeInstanceOf(DataDirLockedError);
        // Says "a different machine" and never repeats the hostname it read:
        // the record carries it so the pid can be known to be meaningless, not
        // so it can be printed into a log.
        expect((outcome as Error).message).toContain('a different machine');
        expect((outcome as Error).message).not.toContain('somewhere-else');
      },
    );
  }, 60_000);

  it('refuses a lockfile it cannot read, rather than treating it as absent', async () => {
    // An EMPTY lockfile is the torn write: an owner between `openSync` and
    // `writeSync`, which is a HELD lock. "Unreadable means free" would hand the
    // directory over at precisely the wrong moment, and it is the shape a
    // hand-edited or truncated file takes too. Nothing can be proven, so
    // nothing is assumed.
    await openWithPlantedLock('empty', '', (outcome) => {
      expect(outcome).toBeInstanceOf(DataDirLockedError);
      expect((outcome as Error).message).toContain('not by whom');
    });
    // Same rule for a record that parses but names no process.
    await openWithPlantedLock('nopid', '{"host":"x","takenAt":"y"}\n', (outcome) => {
      expect(outcome).toBeInstanceOf(DataDirLockedError);
      expect((outcome as Error).message).toContain('it names no process');
    });
  }, 60_000);

  it('takes no lock at all without a directory, which is how the suites run', async () => {
    // NOT a formality. `npm test`, `npm run gen:check` and the e2e server are
    // all in-memory openers -- playwright.config.ts blanks COCKPIT_PGDATA to
    // `''` for exactly that reason -- and an in-memory PGlite database IS its
    // instance, so there is nothing to share and nothing to exclude. If the
    // lock ever reached this path, every one of those would stop dead.
    const [a, b] = await Promise.all([connect(), connect()]);
    expect(await a.query('SELECT 1 AS ok')).toEqual([{ ok: 1 }]);
    expect(await b.query('SELECT 1 AS ok')).toEqual([{ ok: 1 }]);
    await a.close();
    await b.close();

    // And the BLANKED shape, because that is what a blanked environment
    // variable would look like if server/state.ts stopped mapping `''` to
    // undefined. A guard written as `dataDir !== undefined` passes the two
    // opens above and then writes a lockfile into the working directory.
    const strayLock = path.join(process.cwd(), DATA_DIR_LOCK_FILE);
    const blanked = await connect({ dataDir: '' });
    try {
      expect(existsSync(strayLock)).toBe(false);
    } finally {
      await blanked.close();
    }
    expect(existsSync(strayLock)).toBe(false);
  }, 60_000);
});

describe('assertTlsUrl', () => {
  it.each(['disable', 'allow', 'prefer'])('refuses sslmode=%s for a remote host', (mode) => {
    expect(() => assertTlsUrl(`postgres://u:p@db.example.com/app?sslmode=${mode}`)).toThrow(
      /sslmode/,
    );
  });

  it.each([
    'postgres://u:p@db.example.com/app?sslmode=require',
    'postgres://u:p@db.example.com/app',
    'postgres://u:p@localhost/app?sslmode=disable',
    'postgres://u:p@127.0.0.1:5432/app?sslmode=disable',
    'postgres://u:p@[::1]/app?sslmode=prefer',
  ])('allows %s', (url) => {
    expect(() => assertTlsUrl(url)).not.toThrow();
  });

  it('is applied by connect() before any driver is opened', async () => {
    await expect(
      connect({ databaseUrl: 'postgres://u:p@db.example.com/a?sslmode=disable' }),
    ).rejects.toThrow(/sslmode=disable/);
  });
});
