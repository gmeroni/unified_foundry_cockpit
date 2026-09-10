// The password comparison, and the bounds on the hash it compares against.
//
// TWO SUBJECTS, and the second one is the unglamorous half that would actually
// take a deployment down. The first is "does the right password verify and the
// wrong one not". The second is every way `AUTH_PASSWORD_HASH` can be wrong --
// a truncated paste, a mangled character, a cost someone bumped by a digit --
// each of which has to produce `null`, because `readAuthConfig` turns `null`
// into "this deployment has no password", which FAILS CLOSED. A parse that threw
// or, worse, accepted a 1-byte key would fail open.
//
// THE FIXTURE HASH WAS MINTED BY THE SCRIPT, not by this file. ./fixture.ts
// carries that argument: a hash built here would only prove the verifier agrees
// with itself.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FIXTURE_HASH, FIXTURE_PASSWORD } from './fixture.ts';
import {
  deriveKey,
  encodeScryptHash,
  envFileLine,
  KEY_BYTES,
  MIN_PASSWORD_LENGTH,
  parseScryptHash,
  SALT_BYTES,
  SCRYPT_PARAMS,
  verifyPassword,
} from './password.ts';

/** The fixture, parsed. Every test here needs it and it cannot be `null` if the file is coherent. */
function fixture() {
  const hash = parseScryptHash(FIXTURE_HASH);
  expect(hash, 'the committed fixture hash must parse').not.toBeNull();
  return hash!;
}

describe('verifyPassword', () => {
  it('accepts the password the script hashed', async () => {
    // THE CROSS-BOUNDARY TEST. This hash came out of `npm run auth:hash`; this
    // function is what a request runs. Nothing else in the repo connects the two.
    expect(await verifyPassword(FIXTURE_PASSWORD, fixture())).toBe('yes');
  });

  it('refuses a password that differs by one character', async () => {
    expect(await verifyPassword(`${FIXTURE_PASSWORD}x`, fixture())).toBe('no');
    expect(await verifyPassword(FIXTURE_PASSWORD.slice(0, -1), fixture())).toBe('no');
    expect(await verifyPassword(FIXTURE_PASSWORD.toUpperCase(), fixture())).toBe('no');
  });

  it('refuses an empty password against a real hash', async () => {
    // Reachable only through a caller that forgot to check: `handleLogin`
    // rejects an empty field before it gets here. Pinned anyway, because "the
    // empty string verifies" is the shape of failure nobody would look for.
    expect(await verifyPassword('', fixture())).toBe('no');
  });

  it('refuses when the stored key is the right length but the wrong bytes', async () => {
    // The case that separates "compares the bytes" from "compares the lengths".
    const hash = fixture();
    const wrong = Buffer.from(hash.key);
    wrong[0] = wrong[0]! ^ 0xff;
    expect(await verifyPassword(FIXTURE_PASSWORD, { ...hash, key: wrong })).toBe('no');
  });

  it('NEVER REJECTS, whatever the hash carries', async () => {
    // The property `./login.ts` depends on: it has to answer a scrypt failure
    // identically to a wrong password, and a rejection propagating out of here
    // is how that stops being true.
    //
    // WHERE `'error'` IS TESTED, and why it is not here. It is essentially
    // unreachable from a hash: `parseScryptHash`'s bounds exist precisely so
    // that every N, r, p and length it admits is one scrypt will run, and the
    // shapes that look like they should break it do not -- an empty salt derives
    // perfectly well (this test's first case, which is why an earlier version
    // of it asserting `'error'` was simply wrong). What is left is the
    // environment: an allocation failure on a saturated instance, which a test
    // cannot manufacture. `login.test.ts` covers the consequence by injecting
    // the verdict, which is the honest place for it.
    //
    // So this asserts the reachable half: every one of these RESOLVES, with a
    // verdict, rather than throwing.
    const hash = fixture();
    const adversarial = [
      { ...hash, salt: Buffer.alloc(0) },
      { ...hash, salt: Buffer.alloc(64) },
      { ...hash, key: Buffer.alloc(32) },
      { ...hash, N: 16384 },
      { ...hash, r: 1, p: 16 },
    ];

    for (const candidate of adversarial) {
      const verdict = await verifyPassword(FIXTURE_PASSWORD, candidate);
      expect(['yes', 'no', 'error']).toContain(verdict);
    }
  });

  it('verifies a hash whose key is longer than KEY_BYTES, rather than refusing it', async () => {
    // THE LENGTH BRANCH IN `verifyPassword` IS UNREACHABLE, and this is what
    // says so rather than a test asserting it fires. `deriveKey` is asked for
    // `hash.key.length` bytes, not a fixed 32, so the two lengths always agree
    // and the guard above `timingSafeEqual` is belt to that braces -- it exists
    // because `timingSafeEqual` THROWS on a mismatch, and an exception on that
    // line would carry the password up a stack the login handler must not be
    // able to distinguish.
    //
    // What the flexible length actually buys is this: `parseScryptHash` accepts
    // 32..64 bytes, so a hash minted elsewhere with a longer key still verifies
    // instead of reading as "wrong password" -- which would be the most
    // confusing possible way to be wrong.
    const hash = fixture();
    const long = { ...hash, key: await deriveKey(FIXTURE_PASSWORD, hash, 64) };

    expect(long.key).toHaveLength(64);
    expect(await verifyPassword(FIXTURE_PASSWORD, long)).toBe('yes');
    expect(await verifyPassword(`${FIXTURE_PASSWORD}x`, long)).toBe('no');
  });
});

describe('a scrypt that cannot run', () => {
  // THE ONE BRANCH NO INPUT CAN REACH, and the mutation run is what said so:
  // flipping `return 'error'` to `return 'no'` in password.ts left every test in
  // this repo green. `login.test.ts` covers the CONSEQUENCE by injecting the
  // verdict, so it cannot notice; and no hash `parseScryptHash` admits makes
  // scrypt throw, because bounding the parameters is that function's whole job.
  //
  // So the failure is injected at the layer below: `node:crypto.scrypt` is made
  // to call back with an error, which is exactly what an allocation failure on a
  // saturated instance does. Same technique as ./constant-time.test.ts, scoped
  // to this one function with `vi.doMock` rather than a file-wide mock, so the
  // 20 tests above still run against the real crypto.
  it('answers `error`, not `no` and not a rejection', async () => {
    vi.resetModules();
    vi.doMock('node:crypto', async (importOriginal) => {
      const actual = await importOriginal<typeof import('node:crypto')>();
      return {
        ...actual,
        scrypt: (
          _password: unknown,
          _salt: unknown,
          _keylen: unknown,
          _options: unknown,
          callback: (e: Error | null, key?: Buffer) => void,
        ) => callback(new Error('ERR_MEMORY_ALLOCATION_FAILED')),
      };
    });
    try {
      const { parseScryptHash: parse, verifyPassword: verify } = await import('./password.ts');
      const verdict = await verify(FIXTURE_PASSWORD, parse(FIXTURE_HASH)!);

      expect(verdict).toBe('error');
      // Spelled out, because `'no'` is the specific wrong answer: it is what the
      // boolean version collapsed to, and it is what stops `handleLogin` writing
      // the one log line that distinguishes a broken deployment from a typo.
      expect(verdict).not.toBe('no');
    } finally {
      vi.doUnmock('node:crypto');
      vi.resetModules();
    }
  });

  it('answers `yes` through the SAME harness when scrypt works', async () => {
    // The counter-test to the mock rather than to the code: without it, a
    // `verifyPassword` that returned `'error'` unconditionally would pass above.
    vi.resetModules();
    try {
      const { parseScryptHash: parse, verifyPassword: verify } = await import('./password.ts');
      expect(await verify(FIXTURE_PASSWORD, parse(FIXTURE_HASH)!)).toBe('yes');
    } finally {
      vi.resetModules();
    }
  });
});

describe('parseScryptHash accepts what the script mints', () => {
  it('reads back the cost, the salt and the key', () => {
    const hash = fixture();
    expect(hash.N).toBe(SCRYPT_PARAMS.N);
    expect(hash.r).toBe(SCRYPT_PARAMS.r);
    expect(hash.p).toBe(SCRYPT_PARAMS.p);
    expect(hash.salt).toHaveLength(SALT_BYTES);
    expect(hash.key).toHaveLength(KEY_BYTES);
  });

  it('round-trips through encodeScryptHash byte for byte', () => {
    // The property that lets the cost be raised later without invalidating a
    // hash already pasted into Vercel: the parameters travel WITH the hash.
    expect(encodeScryptHash(fixture())).toBe(FIXTURE_HASH);
  });

  it('accepts a hash minted at a different cost, because the cost is in the hash', () => {
    const hash = fixture();
    const cheaper = { ...hash, N: 16384 };
    expect(parseScryptHash(encodeScryptHash(cheaper))).toMatchObject({ N: 16384 });
  });
});

describe('parseScryptHash refuses a hash it cannot trust', () => {
  const hash = () => fixture();

  // Each case names the operator mistake it stands for. Every one of them has to
  // be `null` rather than a throw or a lenient parse, because `readAuthConfig`
  // reads `null` as "no password configured" and refuses everything.
  const rejected: ReadonlyArray<readonly [string, string]> = [
    ['a plain password pasted in by mistake', 'hunter2-hunter2-hunter2'],
    ['an empty string', ''],
    ['a bcrypt hash from somewhere else', '$2b$12$abcdefghijklmnopqrstuv'],
    ['the wrong scheme', 'argon2$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAA'],
    ['a truncated paste (five fields)', 'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA'],
    ['one field too many', `${FIXTURE_HASH}$extra`],
  ];

  for (const [name, encoded] of rejected) {
    it(`refuses ${name}`, () => {
      expect(parseScryptHash(encoded)).toBeNull();
    });
  }

  it('refuses a cost that would hang the login route, or one too cheap to matter', () => {
    // N = 2^30 asks Node for a terabyte; N = 1024 is a cost a GPU does not
    // notice. Both are one keystroke away from the real value.
    expect(parseScryptHash(encodeScryptHash({ ...hash(), N: 1073741824 }))).toBeNull();
    expect(parseScryptHash(encodeScryptHash({ ...hash(), N: 1024 }))).toBeNull();
    // Not a power of two, which scrypt itself would refuse -- so accepting it
    // here would turn a bad hash into a runtime throw on the login path.
    expect(parseScryptHash(encodeScryptHash({ ...hash(), N: 32767 }))).toBeNull();
  });

  it('refuses a cost written in scientific notation', () => {
    // `Number('3e4')` is 30000, so a digits-only check has to come before the
    // value check or `scrypt$3e4$...` parses to a cost nobody wrote.
    expect(parseScryptHash(FIXTURE_HASH.replace('32768', '3e4'))).toBeNull();
  });

  it('refuses r and p outside their range', () => {
    expect(parseScryptHash(encodeScryptHash({ ...hash(), r: 0 }))).toBeNull();
    expect(parseScryptHash(encodeScryptHash({ ...hash(), r: 64 }))).toBeNull();
    expect(parseScryptHash(encodeScryptHash({ ...hash(), p: 0 }))).toBeNull();
    expect(parseScryptHash(encodeScryptHash({ ...hash(), p: 32 }))).toBeNull();
  });

  it('refuses a salt or a key that is too short to be worth comparing', () => {
    expect(parseScryptHash(encodeScryptHash({ ...hash(), salt: Buffer.alloc(8) }))).toBeNull();
    expect(parseScryptHash(encodeScryptHash({ ...hash(), key: Buffer.alloc(16) }))).toBeNull();
  });

  it('refuses base64url that is not base64url, rather than silently shortening the key', () => {
    // THE ONE THAT IS NOT OBVIOUS. `Buffer.from(s, 'base64url')` SKIPS characters
    // it does not recognise, so a key field of `'!!!!'` decodes to zero bytes --
    // and a zero-length key compared against a 32-byte derivation is a comparison
    // that can only be wrong, but a SHORTENED one is a comparison that is weak.
    // The character-class check is what makes the length bounds above mean
    // anything, and this is the test that fails if it is removed.
    const mangled = `scrypt$32768$8$1$${'A'.repeat(43)}$!!!!!!!!`;
    expect(parseScryptHash(mangled)).toBeNull();

    // And with a plausible-looking but illegal character in the middle of a real
    // field, which is what a copy through a rich-text editor produces.
    expect(parseScryptHash(FIXTURE_HASH.replace('$G1s3', '$G1+3'))).toBeNull();
  });
});

/**
 * The `.env.local` round trip, against the real loader.
 *
 * NOT a string-shape test, and the distinction is the whole point. The failure
 * this covers was invisible to every other test in this file: the hash was
 * minted correctly, pasted correctly, and DESTROYED BY THE LOADER on the way in.
 * `@next/env` runs dotenv variable expansion, and `scrypt$N$r$p$salt$key` is
 * five variable references -- so the 104-character fixture arrived as 32
 * characters, `parseScryptHash` returned null, `readAuthConfig` reported no
 * password, and the gate failed CLOSED: every request and every login refused,
 * with the same symptom as a deployment nobody had configured.
 *
 * The assertion is therefore over what @next/env ACTUALLY does to the line
 * `envFileLine` prints -- in a scratch directory, in a CHILD PROCESS, because
 * `loadEnvConfig` memoises within a process and mutates `process.env`. An
 * earlier attempt at this measured its own cache and drew the wrong conclusion
 * twice, which is why the child process is not optional.
 */
describe('envFileLine survives @next/env, which is what reads .env.local', () => {
  /**
   * `loadEnvConfig` in a scratch cwd, in its own process. Returns what the app
   * would read.
   *
   * The probe is written to a FILE rather than passed with `node -e`: the script
   * has to name @next/env by absolute path, that path contains backslashes on
   * Windows, and Windows argument quoting mangles them on the way through
   * CreateProcess. A file has no quoting layer.
   */
  function loadThrough(envLocal: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'authenv-'));
    try {
      writeFileSync(join(dir, '.env.local'), `${envLocal}\n`);
      const nextEnv = createRequire(import.meta.url).resolve('@next/env');
      writeFileSync(
        join(dir, 'probe.cjs'),
        [
          `const { loadEnvConfig } = require(${JSON.stringify(nextEnv)});`,
          `loadEnvConfig(process.cwd(), true, { info() {}, error() {} });`,
          `process.stdout.write(process.env.AUTH_PASSWORD_HASH ?? '');`,
        ].join('\n'),
      );
      const env = { ...process.env };
      delete env.AUTH_PASSWORD_HASH;
      // NODE_ENV=development, EXPLICITLY, and this is not boilerplate: vitest
      // runs with NODE_ENV=test, the child would inherit it, and @next/env skips
      // `.env.local` entirely in test mode. Inheriting it made this test read an
      // empty string and fail while the behaviour it covers was working -- which
      // is also the reason `NODE_ENV=test` "fixes" the gate by hand and is a
      // diagnostic rather than a remedy. `next dev` and `next start` are
      // development and production, so those are the modes that matter.
      env.NODE_ENV = 'development';
      return execFileSync(process.execPath, ['probe.cjs'], { cwd: dir, encoding: 'utf8', env });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('reproduces the hash byte for byte, and parseScryptHash then accepts it', () => {
    const loaded = loadThrough(envFileLine('AUTH_PASSWORD_HASH', FIXTURE_HASH));
    expect(loaded).toBe(FIXTURE_HASH);
    expect(parseScryptHash(loaded)).not.toBeNull();
  });

  it('is not merely quoting: every unescaped form is destroyed', () => {
    // Each of these is something a reasonable person writes, and each fails the
    // gate closed. Asserted rather than described, so a future @next/env that
    // stops expanding turns this red instead of leaving the comment wrong.
    for (const line of [
      `AUTH_PASSWORD_HASH=${FIXTURE_HASH}`, // unquoted
      `AUTH_PASSWORD_HASH="${FIXTURE_HASH}"`, // what `vercel env pull` writes
      `AUTH_PASSWORD_HASH='${FIXTURE_HASH}'`, // single quotes do NOT protect it
    ]) {
      const label = line.slice(0, 27);
      const loaded = loadThrough(line);
      expect(loaded, label).not.toBe(FIXTURE_HASH);
      expect(parseScryptHash(loaded), label).toBeNull();
    }
  });

  it('escapes `$` and nothing else, so the base64url payload is untouched', () => {
    // base64url is [A-Za-z0-9_-]; none of it is special to dotenv. If this ever
    // escaped more, the pasted line would stop matching what Vercel holds.
    const line = envFileLine('AUTH_PASSWORD_HASH', FIXTURE_HASH);
    expect(line).toBe(`AUTH_PASSWORD_HASH="${FIXTURE_HASH.replaceAll('$', '\\$')}"`);
    expect(line.replaceAll('\\$', '$')).toBe(`AUTH_PASSWORD_HASH="${FIXTURE_HASH}"`);
  });
});

describe('the password floor', () => {
  it('is a number the script and the docs can both name', () => {
    // Not a behaviour test -- the floor is enforced in scripts/auth-hash.mjs, at
    // the one moment the plaintext exists. This pins that the constant exists and
    // is the value README and .env.example quote, so a change to it cannot be
    // silent.
    expect(MIN_PASSWORD_LENGTH).toBe(20);
    expect(FIXTURE_PASSWORD.length).toBeGreaterThanOrEqual(MIN_PASSWORD_LENGTH);
  });
});
