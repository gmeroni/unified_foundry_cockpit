// The one password, hashed, and the only comparison allowed to look at it.
//
// WHAT THIS PROTECTS. A Vercel preview URL holding 23 client projects with euro
// contract values and 15 named people. Vercel Authentication sits in front of
// the deployment, which admits anyone in the Vercel team; THIS is what separates
// a team member from client-confidential contract values. So the hash format is
// written down here in full rather than left to a library's defaults, and every
// parameter it accepts is bounded.
//
// THE CLIENT IS NOT NAMED HERE, or anywhere else this change touched, and that
// is a standing rule rather than squeamishness: `data/` is gitignored precisely
// so the engagement's identity stays out of git, and a comment naming it puts it
// back one `grep` away. The first draft of this paragraph did exactly that. The
// phrasing every other file in this layer uses -- "23 client projects with euro
// contract values and 15 named people" -- loses nothing.
//
// SCRYPT, NOT SHA-256 AND NOT PBKDF2. There is exactly one password and it is
// chosen by a human, so the only attack that matters is guessing. scrypt is
// memory-hard: at N = 32768, r = 8 each attempt costs ~32 MB and ~150 ms of one
// core, which is the per-attempt price a GPU or an ASIC cannot discount the way
// it discounts a bare digest. Node ships it in `node:crypto`, so there is no
// dependency to audit.
//
// THE HASH IS SELF-DESCRIBING, and that is deliberate rather than tidy:
//
//     scrypt$<N>$<r>$<p>$<salt base64url>$<key base64url>
//
// The parameters travel WITH the hash, so raising N later does not invalidate
// the hash already pasted into Vercel -- the verifier reads what that hash was
// made with. A format that hard-coded today's cost would make "increase the
// cost" mean "and everyone re-runs auth:hash", which is the kind of migration
// that never happens.
//
// AND EVERY PARSED PARAMETER IS BOUNDED, because `AUTH_PASSWORD_HASH` is an
// operator-supplied string and a typo in it is a denial of service. `N` at 2^30
// would ask Node for 1 TB and hang the login route for every user; a 1-byte salt
// would make the hash a rainbow-table lookup. Out-of-range is `null` -- which
// `readAuthConfig` turns into "this deployment has no password", which fails
// CLOSED (nothing authenticates) rather than open.
//
// NOTHING HERE LOGS, PRINTS OR THROWS WITH THE PASSWORD IN IT. Not in an error
// message, not in a rejection, not in a stack. `verifyPassword` takes the
// plaintext, derives, compares, and returns one of three words; the plaintext
// never reaches a string this module composes, and neither does the error object
// when the derivation fails. That is the whole reason the comparison lives in its
// own module instead of inline in the route handler, where an added
// `console.error` would have the password in scope.
//
// AND IT RETURNS A VERDICT, NOT A BOOLEAN, which is the one thing about this
// module that is about the OPERATOR rather than the attacker. `PasswordVerdict`
// below carries the argument: "wrong password" and "scrypt could not run" have
// to look identical to a client, and must not to whoever runs the deployment.

import { scrypt as scryptCb, timingSafeEqual } from 'node:crypto';

/** The prefix every hash this repo mints carries. Also the format's version. */
const SCHEME = 'scrypt';

/**
 * What `npm run auth:hash` mints with today.
 *
 * N = 2^15 with r = 8 is ~32 MB and ~150 ms per attempt on a 2024 laptop core,
 * which is the standard "interactive login" point on the scrypt curve and the
 * most a Vercel function's default 1 GB can run several of at once without
 * thrashing. `p = 1` because parallelism buys nothing on a single request.
 */
export const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1 } as const;

/** Bytes of salt, and bytes of derived key. 16 is the floor everyone agrees on; 32 is a SHA-256's worth. */
export const SALT_BYTES = 32;
export const KEY_BYTES = 32;

/**
 * THE FLOOR ON PASSWORD LENGTH, and it is load-bearing rather than hygienic.
 *
 * Read `LOGIN_MIN_RESPONSE_MS` in ./login.ts first: this deployment has no
 * cross-instance rate limiter, because the two candidates were a Neon-backed
 * counter (which would make logging in depend on the database opening -- and an
 * empty configured database REFUSES to open, so a fresh deployment would be
 * unloggable-into exactly when someone needs to read the "run npm run
 * push:live" page) and an in-process counter, which on N serverless instances
 * counts one Nth of the attempts and is therefore not a rate limiter at all.
 *
 * What is left is scrypt's per-attempt cost and the entropy of the password. So
 * the entropy is not optional. 20 characters of anything a human would type as a
 * passphrase is comfortably past the point where 150 ms per guess makes the
 * search infeasible; 12 is not, and 12 is what people pick.
 *
 * Enforced in `scripts/auth-hash.mjs`, at the moment the hash is minted, which
 * is the only moment the plaintext exists. It CANNOT be enforced at login: the
 * verifier never sees a password it did not already hash, and a length check
 * there would be a length oracle.
 */
export const MIN_PASSWORD_LENGTH = 20;

/** A parsed `AUTH_PASSWORD_HASH`: the cost it was made with, the salt, the key. */
export interface ScryptHash {
  readonly N: number;
  readonly r: number;
  readonly p: number;
  readonly salt: Buffer;
  readonly key: Buffer;
}

/**
 * `maxmem` for a given cost, in bytes.
 *
 * Node refuses a scrypt call whose working set exceeds `maxmem`, and the DEFAULT
 * IS 32 MB -- which N = 2^15, r = 8 (128 * N * r = 32 MiB exactly) sits right on
 * top of. Left alone it throws `Invalid scrypt params`, which would make the
 * repo's own recommended cost the one cost that does not work. Derived from the
 * parameters rather than set to a big constant, so a hash asking for more memory
 * than its own parameters justify is still refused.
 */
function maxmem(hash: Pick<ScryptHash, 'N' | 'r'>): number {
  return 256 * hash.N * hash.r;
}

/** A power of two, which is what scrypt's N has to be. */
function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 1 && (n & (n - 1)) === 0;
}

/**
 * `scrypt$N$r$p$salt$key` -> the parsed hash, or `null` for anything else.
 *
 * NULL RATHER THAN A THROW, and the difference matters at the call site: the
 * caller is `readAuthConfig`, whose job is to decide whether this deployment has
 * a password at all. A throw would have to be caught somewhere, and the somewhere
 * would be a route handler that must answer identically whether the hash is
 * missing, malformed or simply not matched. One `null` for all three is what
 * makes that identical answer the easy code to write.
 *
 * THE BOUNDS ARE THE POINT OF THIS FUNCTION. Every one of them is a way an
 * operator's typo turns into an outage or a weakness:
 *   * `N` outside 2^14..2^20 -- too cheap to matter, or an allocation that hangs
 *     the route. Must be a power of two or scrypt itself refuses it.
 *   * `r` outside 1..32, `p` outside 1..16 -- same, one order of magnitude down.
 *   * a salt under 16 bytes -- precomputation becomes viable.
 *   * a key under 32 bytes -- fewer bits to match than the password has.
 * Anything unparseable, anything with the wrong number of fields, anything whose
 * base64url does not round-trip: `null`.
 */
export function parseScryptHash(encoded: string): ScryptHash | null {
  const parts = encoded.split('$');
  if (parts.length !== 6) return null;
  const [scheme, rawN, rawR, rawP, rawSalt, rawKey] = parts as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  if (scheme !== SCHEME) return null;

  // `Number()` on '' is 0 and on '1e5' is 100000, so the digits are checked
  // before the value is: a cost written in scientific notation is a typo, not a
  // parameter.
  if (!/^\d+$/.test(rawN) || !/^\d+$/.test(rawR) || !/^\d+$/.test(rawP)) return null;
  const N = Number(rawN);
  const r = Number(rawR);
  const p = Number(rawP);
  if (!isPowerOfTwo(N) || N < 16384 || N > 1048576) return null;
  if (!Number.isInteger(r) || r < 1 || r > 32) return null;
  if (!Number.isInteger(p) || p < 1 || p > 16) return null;

  const salt = decodeBase64Url(rawSalt);
  const key = decodeBase64Url(rawKey);
  if (salt === null || key === null) return null;
  if (salt.length < 16 || salt.length > 64) return null;
  if (key.length < 32 || key.length > 64) return null;

  return { N, r, p, salt, key };
}

/**
 * base64url -> bytes, refusing anything that is not base64url.
 *
 * `Buffer.from(s, 'base64url')` is famously lenient: it skips characters it does
 * not recognise, so `'!!!!'` decodes to an empty buffer rather than failing. A
 * hash with a mangled field would then parse into a SHORTER key -- and a short
 * key is a weak comparison. The character-class check is what makes the length
 * bounds above mean anything.
 */
function decodeBase64Url(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  return Buffer.from(value, 'base64url');
}

/** The `scrypt$...` string to paste into Vercel. Only `scripts/auth-hash.mjs` calls this. */
export function encodeScryptHash(hash: ScryptHash): string {
  return [
    SCHEME,
    hash.N,
    hash.r,
    hash.p,
    hash.salt.toString('base64url'),
    hash.key.toString('base64url'),
  ].join('$');
}

/**
 * One `KEY=value` line, safe to paste into a `.env` file.
 *
 * WHY THIS EXISTS, and it is a real defect rather than a nicety. The format
 * above puts a `$` between every field, and `@next/env` -- which is what loads
 * `.env.local` for `next dev` and `next start` -- runs dotenv VARIABLE EXPANSION
 * over the values it reads. So `scrypt$32768$8$1$salt$key` is read as five
 * variable references and expands to almost nothing: measured, 104 characters
 * and 6 segments arrive as 32 and 1. `parseScryptHash` then returns null,
 * `readAuthConfig` reports a problem, and the gate fails CLOSED -- refusing every
 * request AND every login, which looks exactly like having configured no
 * password at all.
 *
 * It is how `vercel env pull` writes the file that makes this the DEFAULT
 * outcome rather than an unlucky one: it double-quotes every value, and a
 * double-quoted value is expanded.
 *
 * `\$` IS THE ONLY FORM THAT SURVIVES, and the three plausible alternatives all
 * fail, so they are named here rather than left to be re-discovered:
 *
 *   AUTH_PASSWORD_HASH=scrypt$32768$…      expanded -- unquoted is not protected
 *   AUTH_PASSWORD_HASH="scrypt$32768$…"    expanded -- what `vercel env pull` writes
 *   AUTH_PASSWORD_HASH='scrypt$32768$…'    expanded -- single quotes do NOT help
 *                                          here, whatever dotenv's own docs say;
 *                                          @next/env expands them too. Measured.
 *   AUTH_PASSWORD_HASH="scrypt\$32768\$…"  INTACT
 *
 * The backslashes are consumed by the expander, so what the app finally reads is
 * byte-for-byte `encodeScryptHash`'s output. `password.test.ts` proves that round
 * trip against @next/env itself rather than against this comment.
 *
 * NOT a general dotenv escaper. It escapes `$` only, because that is the one
 * character this format contains that dotenv treats specially: base64url is
 * `[A-Za-z0-9_-]`, and the scheme and the three parameters are alphanumeric.
 */
export function envFileLine(name: string, value: string): string {
  return `${name}="${value.replaceAll('$', '\\$')}"`;
}

/**
 * scrypt, promised.
 *
 * Async and not `scryptSync`: 150 ms of a blocked event loop is 150 ms in which
 * nobody else's request moves, and a Vercel instance serves several at once.
 *
 * `keyLength` comes from the CALLER rather than from KEY_BYTES, so a hash minted
 * with a longer key still verifies -- `parseScryptHash` accepts 32..64 bytes, and
 * deriving a fixed 32 would reject the other 32 lengths as "wrong password",
 * which is the most confusing possible way to be wrong.
 */
export function deriveKey(
  password: string,
  params: Pick<ScryptHash, 'N' | 'r' | 'p' | 'salt'>,
  keyLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(
      password,
      params.salt,
      keyLength,
      { N: params.N, r: params.r, p: params.p, maxmem: maxmem(params) },
      (e, derived) => (e ? reject(e) : resolve(derived)),
    );
  });
}

/**
 * What `verifyPassword` decided, with "no" and "could not tell" kept apart.
 *
 * A THREE-WAY ANSWER AND NOT A BOOLEAN, and the reason is operability rather
 * than security. Both `'no'` and `'error'` mean the client is refused, and the
 * RESPONSE must be identical for them -- ./login.ts is built around that. But
 * they mean opposite things to whoever runs the deployment: `'no'` is somebody
 * mistyping a password, and `'error'` is scrypt not running at all, which makes
 * a correct password fail forever.
 *
 * THE FIRST DRAFT COLLAPSED THEM, and this file's header claimed the failure was
 * "reported by the caller against a reference" when no caller reported anything.
 * A `maxmem` refusal after someone raised `N`, or a memory-constrained function,
 * was then byte-identical to a permanently wrong password WITH NO SERVER-SIDE
 * SIGNAL -- an outage whose only symptom is "the password stopped working".
 */
export type PasswordVerdict = 'yes' | 'no' | 'error';

/**
 * Does `password` hash to `hash`?
 *
 * `timingSafeEqual` AND NOT `===`, AND NOT `Buffer.compare`, and the reason is
 * not theoretical. `===` on two strings short-circuits at the first differing
 * byte, so the time it takes to say "no" is a measurement of how many leading
 * bytes of the correct key you guessed. Over a network that signal is noisy, and
 * over enough samples it is still a signal -- and this endpoint has no rate
 * limiter to make "enough samples" expensive. `timingSafeEqual` compares every
 * byte whatever it finds.
 *
 * IT THROWS ON A LENGTH MISMATCH, which is why the length is checked first and
 * why `parseScryptHash` bounds `key.length`. The derived key is always
 * KEY_BYTES; a stored key of a different length is a malformed hash, and the
 * honest answer to a malformed hash is `'error'`, not an exception with the
 * password somewhere up its stack.
 *
 * A THROWN SCRYPT ERROR IS `'error'`, NOT A REJECTION. `deriveKey` can fail for
 * reasons that have nothing to do with the password -- the process out of
 * memory, an allocation refused on a saturated instance -- and a rejection here
 * would propagate into the login handler, which would then have to answer
 * differently from a wrong password. The requirement is that it must not.
 *
 * IT IS NOT REACHABLE FROM A HASH, which is worth saying so nobody looks for a
 * test that fires it: `parseScryptHash`'s bounds admit only parameters scrypt
 * will run, and the shapes that look like they should break it do not (an empty
 * salt derives perfectly well). It is an ENVIRONMENT failure, so
 * `password.test.ts` pins the reachable half -- this never rejects -- and
 * `login.test.ts` pins the consequence by injecting the verdict.
 *
 * BUT IT IS NOT THE SAME AS `'no'`, and that distinction is the whole reason
 * this returns a verdict rather than a boolean: `handleLogin` answers both
 * identically AND logs a reference for this one. See `PasswordVerdict` above for
 * what the first draft got wrong.
 *
 * THE ERROR OBJECT IS DISCARDED HERE. scrypt's own message ("Invalid scrypt
 * params") names no secret, but it is composed from the parameters and this
 * function is the one place in the process holding the plaintext; the caller
 * logs a reference and the cause is recoverable from the parameters in the hash.
 */
export async function verifyPassword(password: string, hash: ScryptHash): Promise<PasswordVerdict> {
  let derived: Buffer;
  try {
    derived = await deriveKey(password, hash, hash.key.length);
  } catch {
    return 'error';
  }
  // Belt to `deriveKey`'s braces. scrypt returns exactly the length it was
  // asked for, so this cannot fire today; it is here because `timingSafeEqual`
  // THROWS on a length mismatch, and an exception on this line would carry the
  // password up a stack the login handler is not allowed to distinguish. It is
  // `'error'` rather than `'no'` because a stored key of the wrong length is a
  // malformed hash, which is the operator's problem and not the user's.
  if (derived.length !== hash.key.length) return 'error';
  return timingSafeEqual(derived, hash.key) ? 'yes' : 'no';
}
