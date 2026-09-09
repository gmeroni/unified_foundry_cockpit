// The credential pair every auth test uses, and where it came from.
//
// MINTED BY `npm run auth:hash`, from the plaintext below, and committed. That
// provenance is the point: a fixture built by calling `encodeScryptHash` inside
// the test would prove that the verifier agrees with itself, which it always
// will. This one crosses the boundary that actually matters -- the script a
// human runs, and the verifier a request runs -- so if the format, the cost or
// the encoding ever drift apart, `password.test.ts` fails.
//
// It is not a secret. It hashes a string that is written two lines below it, and
// nothing anywhere is protected by it.
//
// A `.ts` MODULE RATHER THAN A `.test.ts` ONE, because four test files share it
// and vitest.config.ts's node project includes `server/**/*.test.ts` -- a
// `fixture.test.ts` would be collected as a test file with no tests in it, which
// vitest reports as a failure.

/** 41 characters, comfortably over `MIN_PASSWORD_LENGTH`, and obviously not anyone's. */
export const FIXTURE_PASSWORD = 'unit-test-fixture-password-not-a-real-one';

/** `scrypt$N$r$p$salt$key` for FIXTURE_PASSWORD, as `npm run auth:hash` printed it. */
export const FIXTURE_HASH =
  'scrypt$32768$8$1$2EvsOJToiA_ym7fiD9makV2fui3UTOpk--v8OS52_Tk$G1s3JffPJi1NyUpXj3vCbUJQ8zAcj6fKZN9rvBmM2ig';

/** 48 characters, over `MIN_SECRET_LENGTH`. Fixed so a signature is reproducible across a test file. */
export const FIXTURE_SECRET = 'unit-test-cookie-signing-secret-48-characters-ok';

/** The environment a correctly configured deployment has. Spread and override to break one half of it. */
export const FIXTURE_ENV = {
  AUTH_SECRET: FIXTURE_SECRET,
  AUTH_PASSWORD_HASH: FIXTURE_HASH,
} as const;

/**
 * A token whose signature is REALLY different, at the same length.
 *
 * WHY THIS IS NOT `token.slice(0, -1) + 'B'`, which is what four of these test
 * files tried first and which does not work: the signature is 32 bytes carried
 * in 43 base64url characters, and 43 characters encode 258 bits. The LAST
 * character therefore contributes only four significant bits -- its low two are
 * padding and are discarded on decode. So `A`, `B`, `C` and `D` in the final
 * position all decode to the SAME 32 bytes, and "flipping the last character" is
 * not tampering at all. `require-session.test.ts` failed on it and the other
 * three passed by luck, which is the worse outcome of the two.
 *
 * (That also means a token can be re-encoded with a different final character
 * and still verify. It is the same 256-bit signature written another way, so
 * nothing is gained by it: a forger still needs the right 256 bits.)
 *
 * So this decodes, flips every bit of the first byte, and re-encodes: same
 * length, guaranteed different bytes, and the comparison is what has to refuse
 * it rather than the length check in front of the comparison.
 */
export function tamperSignature(token: string): string {
  const lastDot = token.lastIndexOf('.');
  const payload = token.slice(0, lastDot);
  const bytes = Buffer.from(token.slice(lastDot + 1), 'base64url');
  bytes[0] = bytes[0]! ^ 0xff;
  return `${payload}.${bytes.toString('base64url')}`;
}
