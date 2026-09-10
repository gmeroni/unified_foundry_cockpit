// The credentials this suite signs in with, and where it keeps the cookie.
//
// A REAL PASSWORD AND A REAL HASH, COMMITTED, and that is safe for exactly the
// reasons playwright.config.ts's `DISPOSABLE_STORE` is safe. The server these
// authenticate against is started by that config, on 127.0.0.1, on its own
// port, with `DATABASE_URL` and `COCKPIT_PGDATA` blanked -- so it is an
// in-memory PGlite database seeded from db/seed.sql that lives and dies with the
// run. There is nothing behind this password but the eight-project demo dataset.
//
// THE POINT OF USING REAL ONES is that the suite then exercises the REAL gate:
// scrypt at the parameters `npm run auth:hash` mints, the HMAC-signed
// `__Host-` cookie, the constant-response floor, the CSP. A test-mode bypass
// would leave every one of those unproven in a browser, and a bypass is the
// thing most likely to survive into a deployment.
//
// THE HASH WAS MINTED BY `npm run auth:hash`, from the plaintext below, which is
// also how the script itself is end-to-end tested: if the format, the cost or
// the encoding ever change, this hash stops verifying and every spec fails at
// the setup step rather than mysteriously later.
//
// THE PASSWORD IS DELIBERATELY OVER `MIN_PASSWORD_LENGTH` (20). Not because the
// verifier checks -- it cannot, a length check at login would be a length oracle
// -- but because `auth:hash` refuses to mint a shorter one, so a test credential
// under the floor could not have been produced by the documented path.

import { existsSync, readFileSync } from 'node:fs';
// `.ts` EXPLICITLY, unlike the extensionless imports the rest of e2e/ uses.
// Playwright's loader and `tsc` both resolve either; bare `node` resolves only
// this one, and `scripts/check-gate.mjs` imports this module under bare node to
// reach the credentials below. Same reason every file under db/ spells its
// extension out.
import { SESSION_COOKIE } from '../server/auth/session.ts';

/** Plaintext, for the one place that types it: e2e/auth.setup.ts. */
export const E2E_PASSWORD = 'e2e-disposable-localhost-password';

/** `scrypt$N$r$p$salt$key`, minted from E2E_PASSWORD by `npm run auth:hash`. */
export const E2E_PASSWORD_HASH =
  'scrypt$32768$8$1$xkkWOreJuK1WwVH9F8wkqLY7hV4dyQs5k143fwqXwNA$w5LdOXytyrHo3my6K-IvvtuE3ZRMCQF09lk8oqKDQt0';

/**
 * The cookie-signing secret for the disposable server. 64 characters, well over
 * `MIN_SECRET_LENGTH`; fixed rather than random so a re-run of a single spec
 * against a server that is still up does not invalidate the stored state.
 */
export const E2E_AUTH_SECRET = 'e2e-only-cookie-signing-secret-for-a-disposable-127.0.0.1-server';

/**
 * `E2E_PASSWORD_HASH` in whichever form survives `@next/env` into a spawned
 * Next server. Both `playwright.config.ts` (`next dev`) and
 * `scripts/check-gate.mjs` (`next start`) hand a server its credentials this
 * way, and both were silently defeated by the same thing.
 *
 * THE PROBLEM. A scrypt hash is `scrypt$N$r$p$salt$key`, and @next/env runs
 * dotenv VARIABLE EXPANSION over what it loads, so every `$…` group reads as a
 * variable reference and expands to nothing. Measured on the hash above: 104
 * characters and 6 segments arrive as 32 and 1, `parseScryptHash` refuses it,
 * and `server/auth/gate.ts` fails CLOSED -- so the server rejects every request
 * AND every login, and the whole suite dies at `setup` with a message about a
 * malformed hash rather than about anything a spec did.
 *
 * THE RULE IS NARROWER THAN IT LOOKS, and getting it backwards breaks the OTHER
 * environment, so all four measured cases are written out:
 *
 *   a loaded env file defines the key?   value we pass   what the server reads
 *   ---------------------------------   -------------   ---------------------
 *   no                                  raw             the raw hash   (works)
 *   no                                  escaped         literal `\$`   (refused)
 *   yes                                 raw             the FILE's value,
 *                                                       expanded away (refused)
 *   yes                                 escaped         the raw hash   (works)
 *
 * So neither form is right unconditionally: CI has no `.env.local` and needs the
 * raw one; a developer's machine has one and needs the escaped one. Escaping
 * always would turn a green CI red.
 *
 * AND NOTE THE THIRD ROW: this is not merely a bug about a badly quoted
 * `.env.local`. A CORRECTLY escaped one still defines the key, still wins over
 * the env we pass, and would hand the suite the developer's own credential --
 * which `auth.setup.ts` cannot sign in with, because it types E2E_PASSWORD.
 * Escaping is what makes the value we pass win.
 *
 * `mode` picks the file list, because @next/env's is mode-dependent and a file
 * it does not load cannot expand anything. `next dev` is development;
 * `next start` is production. `.env.local` is skipped entirely under `test`,
 * which is why running either tool with NODE_ENV=test appears to "fix" this and
 * is a diagnostic rather than a remedy.
 */
export function passwordHashForServer(mode: 'development' | 'production'): string {
  const files = [`.env.${mode}.local`, '.env.local', `.env.${mode}`, '.env'];
  const defined = files.some(
    (file) =>
      existsSync(file) &&
      /^[ \t]*(?:export[ \t]+)?AUTH_PASSWORD_HASH[ \t]*=/m.test(readFileSync(file, 'utf8')),
  );
  // `\$` is what the expander consumes. It is NOT a shell quote, and it must not
  // be "simplified" to single quotes: @next/env expands single-quoted values
  // too. server/auth/password.ts's `envFileLine` has the same escape and a test
  // that proves the round trip against @next/env itself.
  return defined ? E2E_PASSWORD_HASH.replaceAll('$', '\\$') : E2E_PASSWORD_HASH;
}

/**
 * Where the signed-in browser state is written and read.
 *
 * Under `test-results/`, which is Playwright's own `outputDir` and is already
 * gitignored, and which Playwright clears at the start of every run -- so the
 * setup project always writes it fresh and no stale cookie can make a later run
 * pass for the wrong reason. That last property is the whole reason it is not in
 * a hand-made directory.
 */
export const STORAGE_STATE = 'test-results/.auth/state.json';

/** The login page's path. `e2e/routes.ts` holds every other URL. */
export const LOGIN_URL = '/login';

/**
 * The session cookie as a `Cookie:` header value, read out of the stored state.
 *
 * WHY THE SUITE HAS TO SPELL THE HEADER OUT, which took a run to find out.
 * `storageState` reaches Playwright's `request` fixture, and the cookie in it is
 * correct -- but the cookie is `Secure` (the `__Host-` prefix requires it) and
 * this server is plain http on 127.0.0.1. Chromium treats loopback as a
 * potentially trustworthy origin and both stores AND sends it, which is why
 * every `page` interaction works and `auth.setup.ts` passes. Playwright's
 * `APIRequestContext` is not a browser: it enforces `Secure` strictly, with no
 * loopback exception, so it holds the cookie and sends nothing. Every spec that
 * reaches /api/state through `request` then got a 401.
 *
 * THE FIX IS NOT TO DROP `Secure`. That would mean the suite exercises a
 * different cookie from the one production sets, on the axis that matters most,
 * to work around a limitation of the HTTP client rather than a defect in the
 * gate. Setting the header explicitly is also the honest model of what this
 * fixture IS -- a non-browser consumer, which manages its own cookies.
 *
 * Read at fixture time rather than at config time because the file does not
 * exist until the `setup` project has run.
 */
export function storedSessionCookie(): string {
  const state = JSON.parse(readFileSync(STORAGE_STATE, 'utf8')) as {
    cookies?: { name: string; value: string }[];
  };
  const cookie = state.cookies?.find((c) => c.name === SESSION_COOKIE);
  if (cookie === undefined) {
    // Loud, and by name: the alternative is eighteen specs failing at a landmark
    // with a 401 three frames down the stack, which is what happened.
    throw new Error(
      `${STORAGE_STATE} holds no ${SESSION_COOKIE}. The setup project did not sign in.`,
    );
  }
  return `${cookie.name}=${cookie.value}`;
}
