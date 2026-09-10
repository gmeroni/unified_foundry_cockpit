// `npm run auth:hash`, run as a real process.
//
// THE GAP THIS CLOSES is the same one db/portability.test.ts exists for, one
// directory over. `scripts/auth-hash.mjs` imports `../server/auth/password.ts`
// and `../server/auth/session.ts` under Node's native type STRIPPING, which
// accepts strictly less syntax than the esbuild every other test in this repo
// compiles with -- no enums, no namespaces, no parameter properties, no
// decorators. `db/portability.test.ts` spawns a real node process per `db/*.ts`
// for exactly this reason, and `server/` is outside the directory it globs.
//
// So without this file: add an enum to `server/auth/session.ts` and the whole
// suite stays green while `npm run auth:hash` -- the ONLY way a password is ever
// minted, and the one command the user runs themselves -- dies with a syntax
// error they have no reason to expect.
//
// A CHILD PROCESS, not an import, and that is the whole point: importing the
// script here would compile it with esbuild and prove nothing. `scripts/**/*.test.mjs`
// is already in vitest.config.ts's node project (css-parity.test.mjs and
// tokens.test.mjs are the precedent).
//
// AND IT CROSSES THE ONE BOUNDARY NOTHING ELSE DOES: the hash this script prints
// is fed to `parseScryptHash` + `verifyPassword`, which is what a request runs.
// server/auth/fixture.ts holds a hash minted the same way and pins the format
// against drift; this pins that the SCRIPT is what can mint one.
//
// THE PASSWORD BELOW IS A THROWAWAY, arrives on stdin (never as an argument, so
// never in a process listing), and is longer than MIN_PASSWORD_LENGTH so the
// documented path can produce it at all.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseScryptHash, verifyPassword, MIN_PASSWORD_LENGTH } from '../server/auth/password.ts';
import { MIN_SECRET_LENGTH, readAuthConfig } from '../server/auth/session.ts';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SCRIPT = join(ROOT, 'scripts', 'auth-hash.mjs');

const PASSWORD = 'a-throwaway-password-for-this-test-only';

/**
 * Run the script with `input` on stdin. Returns stdout, stderr and the exit code.
 *
 * `spawnSync` and not `execFileSync`, which was the first version and could not
 * see stderr on a SUCCESSFUL run: `execFileSync` returns stdout and surfaces
 * stderr only on the thrown error, so the "prints a fresh AUTH_SECRET on
 * stderr" test looked at an empty string and failed for a reason that was not
 * the script's. Everything this file asserts about the guidance and the prompts
 * lives on stderr, so both streams have to come back either way.
 */
function run(input) {
  const result = spawnSync(process.execPath, [SCRIPT], {
    input,
    encoding: 'utf8',
    timeout: 60_000,
  });
  return {
    code: result.status ?? 1,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
  };
}

describe('the script a human runs to mint the password hash', () => {
  it('runs at all under bare node, which esbuild cannot tell you', () => {
    // The portability assertion, and the reason it is first: if this fails, the
    // cause is a syntax construct in server/auth/*.ts that Node's type stripper
    // refuses, and every other test in this file would fail for the same reason
    // without saying why.
    const { code, stderr } = run(`${PASSWORD}\n`);
    expect(stderr).not.toContain('SyntaxError');
    expect(stderr).not.toContain('ERR_UNSUPPORTED');
    expect(code, stderr).toBe(0);
  });

  it('prints ONE line on stdout, and it is a hash the verifier accepts', async () => {
    const { stdout } = run(`${PASSWORD}\n`);

    // Exactly one line. `npm run auth:hash > hash.txt` is documented as
    // capturing the hash and nothing else, so anything extra on stdout -- a
    // prompt, a banner, a suggested secret -- breaks the documented usage.
    const lines = stdout.trim().split('\n');
    expect(lines).toHaveLength(1);

    const hash = parseScryptHash(lines[0]);
    expect(hash, `not a parseable hash: ${lines[0]}`).not.toBeNull();
    expect(await verifyPassword(PASSWORD, hash)).toBe('yes');
    expect(await verifyPassword(`${PASSWORD}x`, hash)).toBe('no');
  });

  it('mints a hash that makes a complete, valid configuration', () => {
    // One step further than "it parses": the printed hash plus a long enough
    // secret has to satisfy `readAuthConfig`, which is what the deployment
    // actually calls. A hash that parsed but failed a bound here would be a
    // deployment that refuses every request.
    const [hash] = run(`${PASSWORD}\n`).stdout.trim().split('\n');
    const result = readAuthConfig({
      AUTH_SECRET: 'x'.repeat(MIN_SECRET_LENGTH),
      AUTH_PASSWORD_HASH: hash,
    });
    expect(result.ok).toBe(true);
  });

  it('never puts the password on stdout or stderr', () => {
    // The whole promise of the script. Checked against BOTH streams, because
    // the prompts and the guidance go to stderr and it would be the easier
    // place to leak into.
    const { stdout, stderr } = run(`${PASSWORD}\n`);
    expect(stdout).not.toContain(PASSWORD);
    expect(stderr).not.toContain(PASSWORD);
    // Nor any run of it long enough to be a crib.
    expect(stdout).not.toContain(PASSWORD.slice(0, 12));
    expect(stderr).not.toContain(PASSWORD.slice(0, 12));
  });

  it('prints a fresh, long-enough AUTH_SECRET on stderr, different every time', () => {
    // The convenience half, and it has to be usable: a suggested secret under
    // the floor would produce a deployment that refuses every request, and a
    // constant one would be a hardcoded key.
    const first = run(`${PASSWORD}\n`).stderr;
    const second = run(`${PASSWORD}\n`).stderr;

    const secretOf = (stderr) => {
      const line = stderr
        .split('\n')
        .map((l) => l.trim())
        .find((l) => /^[A-Za-z0-9_-]{40,}$/.test(l));
      return line;
    };

    const a = secretOf(first);
    const b = secretOf(second);
    expect(a, 'a suggested AUTH_SECRET on stderr').toBeDefined();
    expect(a.length).toBeGreaterThanOrEqual(MIN_SECRET_LENGTH);
    expect(a).not.toBe(b);
  });

  it('refuses a password under the floor, and names the floor but not the password', () => {
    const short = 'too-short';
    expect(short.length).toBeLessThan(MIN_PASSWORD_LENGTH);

    const { code, stdout, stderr } = run(`${short}\n`);
    expect(code).toBe(1);
    // Nothing on stdout, so `> hash.txt` cannot capture a partial success.
    expect(stdout.trim()).toBe('');
    expect(stderr).toContain(String(MIN_PASSWORD_LENGTH));
    expect(stderr).not.toContain(short);
  });

  it('refuses an empty stdin the same way', () => {
    const { code, stdout } = run('');
    expect(code).toBe(1);
    expect(stdout.trim()).toBe('');
  });

  it('mints a DIFFERENT hash for the same password every time, because of the salt', () => {
    // Two runs, same input. Different hashes means the salt is random -- which
    // is also what makes re-running `auth:hash` on the same password rotate
    // every live session, per server/auth/session.ts's key derivation.
    const [first] = run(`${PASSWORD}\n`).stdout.trim().split('\n');
    const [second] = run(`${PASSWORD}\n`).stdout.trim().split('\n');
    expect(first).not.toBe(second);
  });

  /**
   * THE WHOLE CHAIN, END TO END: what the script prints for `.env.local`, put
   * into a `.env.local`, read by the loader Next actually uses, parsed by the
   * verifier a request runs.
   *
   * Every other test here checks one link. This one existed nowhere, and the
   * gap is what shipped a broken gate: the hash was minted correctly, the guidance
   * was followed, and @next/env destroyed the value in between -- it runs dotenv
   * variable expansion, and `scrypt$N$r$p$salt$key` is five variable references.
   * The instruction the script printed was simply wrong, and no test could say so
   * because none of them read a `.env` file.
   */
  it('prints a .env.local line that @next/env reproduces, and the verifier accepts', () => {
    const { stdout, stderr } = run(`${PASSWORD}\n`);
    const hash = stdout.trim();

    // The guidance line, taken from the script's own output rather than rebuilt
    // here -- rebuilding it would test this file's idea of the format.
    const line = stderr
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.startsWith('AUTH_PASSWORD_HASH='));
    expect(line, 'the script must print a ready-to-paste .env.local line').toBeDefined();

    // It has to be escaped, or it does not survive the next step.
    expect(line).toContain('\\$');

    const dir = mkdtempSync(join(tmpdir(), 'authhash-'));
    try {
      writeFileSync(join(dir, '.env.local'), `${line}\n`);
      writeFileSync(
        join(dir, 'probe.cjs'),
        [
          `const { loadEnvConfig } = require(${JSON.stringify(createRequire(import.meta.url).resolve('@next/env'))});`,
          `loadEnvConfig(process.cwd(), true, { info() {}, error() {} });`,
          `process.stdout.write(process.env.AUTH_PASSWORD_HASH ?? '');`,
        ].join('\n'),
      );
      const env = { ...process.env };
      delete env.AUTH_PASSWORD_HASH;
      // NODE_ENV=development explicitly: vitest runs as `test`, and @next/env
      // skips `.env.local` entirely in test mode, so an inherited NODE_ENV makes
      // this read an empty string and fail for the wrong reason.
      env.NODE_ENV = 'development';
      const loaded = spawnSync(process.execPath, ['probe.cjs'], {
        cwd: dir,
        encoding: 'utf8',
        env,
      });

      // Byte for byte the hash on stdout -- the one pasted into Vercel.
      expect(String(loaded.stdout)).toBe(hash);
      expect(parseScryptHash(String(loaded.stdout))).not.toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps stdout UNESCAPED, because Vercel stores a value verbatim', () => {
    // The two forms are not interchangeable and the failure would be silent:
    // an escaped value pasted into Vercel is a hash with five stray backslashes,
    // which `parseScryptHash` refuses -- so the deployment would fail closed
    // while the local machine worked.
    const { stdout } = run(`${PASSWORD}\n`);
    expect(stdout).not.toContain('\\');
    expect(stdout.trim().split('$')).toHaveLength(6);
  });
});
