// `timingSafeEqual` IS ON THE COMPARISON PATH. Both of them.
//
// ITS OWN FILE, because the only way to hold this claim still is to replace
// `node:crypto` for the whole module registry, and doing that in
// ./password.test.ts or ./session.test.ts would put a mock under every other
// test in those files -- including the ones whose subject is that the real
// crypto produces the right answer.
//
// WHY IT NEEDS A TEST AT ALL. `a === b` on two base64 strings, or
// `derived.equals(stored)`, or `Buffer.compare(a, b) === 0`, all pass every
// other test in this directory. Every one of them short-circuits at the first
// differing byte, so the time taken to say "no" is a measurement of how many
// leading bytes of the correct value the caller guessed. Over a network that is
// noisy; over enough samples it is still a signal, and `/api/login` has no rate
// limiter to make "enough samples" expensive (./login.ts's header says why not).
// So a swap to `===` is a regression that nothing else here would notice, and
// this file is what notices it.
//
// THE MOCK WRAPS THE REAL FUNCTION rather than replacing its behaviour, so these
// are still end-to-end assertions about the real comparison: the right password
// verifies, the wrong one does not, and `timingSafeEqual` was what decided.
//
// `vi.mock` IS HOISTED above the imports below, which is what makes the modules
// under test bind to the wrapped export rather than to the original.

import { beforeEach, describe, expect, it, vi } from 'vitest';

// `vi.hoisted` and not a plain `const`: `vi.mock`'s factory is lifted to the top
// of the file, above every import, so a module-scope variable it closes over is
// not initialised yet -- vitest reports it as "Cannot access
// 'timingSafeEqualSpy' before initialization", which is how this file was first
// written and what it did.
const { timingSafeEqualSpy } = vi.hoisted(() => ({ timingSafeEqualSpy: vi.fn() }));

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  // The REAL function, wrapped. So these stay end-to-end assertions about the
  // real comparison: the right password verifies, the wrong one does not, and
  // `timingSafeEqual` was what decided.
  timingSafeEqualSpy.mockImplementation(actual.timingSafeEqual);
  return { ...actual, timingSafeEqual: timingSafeEqualSpy };
});

// Dynamic imports, so they resolve AFTER the mock is registered.
const { FIXTURE_ENV, FIXTURE_HASH, FIXTURE_PASSWORD, tamperSignature } =
  await import('./fixture.ts');
const { parseScryptHash, verifyPassword } = await import('./password.ts');
const { mintSession, readAuthConfig, verifySession } = await import('./session.ts');

beforeEach(() => {
  timingSafeEqualSpy.mockClear();
});

function config() {
  const result = readAuthConfig(FIXTURE_ENV);
  if (!result.ok) throw new Error('the fixture environment must be valid');
  return result.config;
}

describe('the PASSWORD comparison', () => {
  it('goes through timingSafeEqual for a correct password', async () => {
    const hash = parseScryptHash(FIXTURE_HASH)!;

    expect(await verifyPassword(FIXTURE_PASSWORD, hash)).toBe('yes');
    expect(timingSafeEqualSpy).toHaveBeenCalledTimes(1);

    // And on the two values that matter: the derived key and the stored key,
    // both full-length buffers. A comparison of anything shorter -- a prefix, a
    // hex string, a length -- would show up here.
    const [derived, stored] = timingSafeEqualSpy.mock.calls[0] as [Buffer, Buffer];
    expect(derived).toHaveLength(hash.key.length);
    expect(Buffer.from(stored)).toEqual(hash.key);
  });

  it('goes through timingSafeEqual for a WRONG password too', async () => {
    // The path an attacker actually exercises. A `===` fast path taken only on
    // the failure branch would be the whole vulnerability and would leave the
    // success test above green.
    const hash = parseScryptHash(FIXTURE_HASH)!;

    expect(await verifyPassword('definitely-not-the-password', hash)).toBe('no');
    expect(timingSafeEqualSpy).toHaveBeenCalledTimes(1);
  });
});

describe('the SESSION SIGNATURE comparison', () => {
  it('goes through timingSafeEqual for a valid cookie', () => {
    const token = mintSession(config());

    expect(verifySession(config(), token)).toBe(true);
    // `readAuthConfig` and `mintSession` are HMACs, not comparisons, so the only
    // call is the signature check.
    expect(timingSafeEqualSpy).toHaveBeenCalledTimes(1);

    const [presented, expected] = timingSafeEqualSpy.mock.calls[0] as [Buffer, Buffer];
    expect(presented).toHaveLength(32);
    expect(expected).toHaveLength(32);
  });

  it('goes through timingSafeEqual for a TAMPERED cookie', () => {
    const tampered = tamperSignature(mintSession(config()));

    expect(verifySession(config(), tampered)).toBe(false);
    expect(timingSafeEqualSpy).toHaveBeenCalledTimes(1);
  });

  it('does NOT reach it for a token of the wrong shape', () => {
    // The length and charset checks come first, deliberately: `timingSafeEqual`
    // THROWS on a length mismatch, so reaching it with a short signature would
    // be an exception rather than a refusal. Nothing is leaked by refusing on
    // length -- the length is the attacker's own choice.
    for (const junk of ['', 'garbage', '1.2', `1.999.${'A'.repeat(10)}`, '1.999.!!!!']) {
      expect(verifySession(config(), junk), junk).toBe(false);
    }
    expect(timingSafeEqualSpy).not.toHaveBeenCalled();
  });
});
