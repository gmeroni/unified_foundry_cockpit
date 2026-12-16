// The passkey decision, value by value.
//
// THE WHOLE INPUT SPACE IS SMALL AND THIS FILE ENUMERATES IT. `amr` is a claim
// off a JWT, so the function takes `unknown` and every narrowing is a branch --
// which means "not an array", "empty array", "array of non-strings" and "array
// of the wrong strings" are four different ways to be refused and each one is a
// line somebody could delete without a test noticing.
//
// THE ASSERTIONS ARE MOSTLY `false`, and that is the shape of the subject. This
// function's job is refusing; a test suite for it that mostly asserts `true`
// would be testing the happy path of a lock.

import { describe, expect, it } from 'vitest';
import {
  describePasskeyRefusal,
  hasNoPasskeyEvidence,
  isPasskeyAuthentication,
  AUTHN_METHODS_CLAIM,
  passkeyEvidence,
  PASSKEY_AMR,
  REFUSED_AMR,
} from './passkey.ts';

describe('isPasskeyAuthentication accepts', () => {
  // Every value in PASSKEY_AMR, derived from the constant rather than written
  // out again -- so adding one without thinking about it still gets a test, and
  // removing one cannot leave a stale assertion passing.
  for (const method of PASSKEY_AMR) {
    it(`a login whose amr is exactly [${method}]`, () => {
      expect(isPasskeyAuthentication([method])).toBe(true);
    });

    it(`[${method}] alongside a stronger second factor`, () => {
      // A passkey PLUS a TOTP code is a stronger login than a passkey alone, so
      // refusing it would be refusing security. Only `pwd` is refused, and this
      // is what says the refusal is narrow.
      expect(isPasskeyAuthentication([method, 'mfa', 'otp'])).toBe(true);
    });
  }

  it('a login carrying both possession factors', () => {
    expect(isPasskeyAuthentication([...PASSKEY_AMR])).toBe(true);
  });

  // NAMED, not derived. The loop above reads PASSKEY_AMR, so it follows the
  // constant wherever it goes and cannot notice a value being DELETED from it.
  // `phr` is the one value Auth0 documents for a passkey login, so dropping it
  // would lock every user out of production -- exactly the outage this file's
  // header warns about. Spelling it out is what makes that a failing test
  // rather than a silent regression.
  it('phr, which is what Auth0 documents for a passkey', () => {
    expect(PASSKEY_AMR).toContain('phr');
    expect(isPasskeyAuthentication(['phr'])).toBe(true);
  });

  // NAMED for the same reason `phr` is: the loop follows the constant and so
  // cannot notice a deletion. These four are what the Action actually reports
  // in `event.authentication.methods[].name`, and this deployment gets in
  // through them and nothing else -- production carries no `amr` at all.
  for (const method of ['passkey', 'webauthn', 'webauthn-roaming', 'webauthn-platform']) {
    it(`${method}, an Auth0 authentication-method name`, () => {
      expect(PASSKEY_AMR).toContain(method);
      expect(isPasskeyAuthentication([method])).toBe(true);
    });
  }
});

describe('passkeyEvidence', () => {
  // WHICH CLAIM IS JUDGED. Production sends no `amr`, so the Action's claim is
  // the real input and `amr` is the fallback for an IdP that behaves.
  it('prefers the Action claim over amr', () => {
    const user = { sub: 'auth0|1', amr: ['pwd'], [AUTHN_METHODS_CLAIM]: ['passkey'] };
    expect(passkeyEvidence(user)).toEqual(['passkey']);
    expect(isPasskeyAuthentication(passkeyEvidence(user))).toBe(true);
  });

  it('falls back to amr when the Action claim is absent', () => {
    expect(passkeyEvidence({ sub: 'auth0|1', amr: ['phr'] })).toEqual(['phr']);
  });

  it('is undefined when neither is present, which is refused', () => {
    // The exact shape production returned twice on 2026-09-10, before the
    // Action existed. It must stay refused, and it must stay distinguishable
    // in the log from "the Action ran and reported nothing".
    const evidence = passkeyEvidence({ sub: 'auth0|1' });
    expect(evidence).toBeUndefined();
    expect(isPasskeyAuthentication(evidence)).toBe(false);
    expect(describePasskeyRefusal(evidence)).toContain('no usable amr');
  });

  it('an EMPTY Action claim is refused, not treated as missing', () => {
    // The Action sets the claim even when Auth0 reports no methods, so this
    // says "installed, and it saw nothing" rather than "not installed". Both
    // refuse; only the log tells the operator which tenant problem they have.
    const user = { sub: 'auth0|1', [AUTHN_METHODS_CLAIM]: [] };
    expect(passkeyEvidence(user)).toEqual([]);
    expect(isPasskeyAuthentication(passkeyEvidence(user))).toBe(false);
  });

  it('does not let a password through on the Action claim either', () => {
    const user = { sub: 'auth0|1', [AUTHN_METHODS_CLAIM]: ['password'] };
    expect(isPasskeyAuthentication(passkeyEvidence(user))).toBe(false);
  });
});

describe('hasNoPasskeyEvidence', () => {
  // ABSENT, NOT WRONG. The gate sends an absent-evidence session to log in once
  // more and a wrong-method one to /denied, so this line is the whole difference
  // between a retry and a refusal. It must never be true for anything carrying
  // a method, least of all a password.
  it('is true for evidence that is not there', () => {
    for (const evidence of [undefined, null, []]) {
      expect(hasNoPasskeyEvidence(evidence), JSON.stringify(evidence)).toBe(true);
    }
  });

  it('is false for every claim that names a method, accepted or refused', () => {
    for (const evidence of [['passkey'], ['pwd'], ['federated'], ['otp'], ['pwd', 'swk']]) {
      expect(hasNoPasskeyEvidence(evidence), JSON.stringify(evidence)).toBe(false);
    }
  });

  it('is false for a malformed claim, which is refused rather than retried', () => {
    for (const evidence of ['passkey', '', 0, {}, [42], ['passkey', 42], [null]]) {
      expect(hasNoPasskeyEvidence(evidence), JSON.stringify(evidence)).toBe(false);
    }
  });
});

describe('isPasskeyAuthentication refuses', () => {
  // The direction that matters. Each of these is a real token shape, and every
  // one of them would be admitted by the tempting wrong implementation --
  // `Array.isArray(amr) && amr.length > 0`.
  const refused: ReadonlyArray<readonly [string, unknown]> = [
    ['a password login', ['pwd']],
    ['a password login that also completed MFA', ['pwd', 'mfa']],
    ['a password login with a TOTP second factor', ['pwd', 'mfa', 'otp']],
    ['a password login with an SMS second factor', ['pwd', 'sms']],
    ['a federated (social) login', ['fed']],
    ['an email-code passwordless login', ['email']],
    ['an SMS passwordless login', ['sms']],
    ['a bare `mfa` with no method beside it', ['mfa']],
    ['`pop` alone, which is not specific to WebAuthn', ['pop']],
    ['an absent claim', undefined],
    ['a null claim', null],
    ['an empty array', []],
    ['a string rather than an array', 'swk'],
    ['a space-joined string, which is how some providers spell it', 'swk mfa'],
    ['a number', 1],
    ['an object', { swk: true }],
    ['an array with a non-string in it', ['swk', 42]],
    ['an array of nulls', [null]],
  ];

  for (const [name, amr] of refused) {
    it(name, () => {
      expect(isPasskeyAuthentication(amr)).toBe(false);
    });
  }

  // THE POLICY CHOICE, PINNED, AND IT NEEDS ITS OWN CASES. Every `pwd` entry in
  // the table above is also missing a possession factor, so all of them pass on
  // an implementation that has NO `pwd` rule at all -- measured: dropping the
  // REFUSED_AMR check leaves the table entirely green. These are the cases where
  // the two rules disagree, so these are the ones that hold the policy.
  //
  // The login below is cryptographically STRONGER than a bare passkey and is
  // refused anyway, because this deployment's rule is that no password exists --
  // so a `pwd` in an amr is evidence the tenant has drifted, and the first
  // sign-in is when that should be noticed. Changing it means editing
  // REFUSED_AMR and these tests together, which is the review it deserves.
  for (const method of PASSKEY_AMR) {
    it(`a password login even with ${method} beside it`, () => {
      expect(isPasskeyAuthentication(['pwd', method])).toBe(false);
    });

    it(`a password login with ${method} as a second factor and mfa completed`, () => {
      expect(isPasskeyAuthentication(['pwd', method, 'mfa'])).toBe(false);
    });
  }

  it('is not fooled by a value that merely CONTAINS an accepted one', () => {
    // `includes` on the array, not `some(m => m.includes(...))`. A substring
    // match would admit `swkx`, and `amr` is attacker-influenced only in the
    // sense that a compromised IdP could send anything -- but the failure is
    // silent and the fix is a character.
    expect(isPasskeyAuthentication(['swkx'])).toBe(false);
    expect(isPasskeyAuthentication(['xhwk'])).toBe(false);
    expect(isPasskeyAuthentication(['SWK'])).toBe(false);
  });
});

describe('the constants', () => {
  it('never list a method as both accepted and refused', () => {
    // A contradiction here would be resolved silently by the order of the two
    // checks in `isPasskeyAuthentication`, which is not where a policy should be
    // decided.
    for (const method of PASSKEY_AMR) expect(REFUSED_AMR).not.toContain(method);
  });

  it('refuse the password', () => {
    // Stated as an assertion rather than left to the table above, because this
    // single value is the whole reason the module exists.
    expect(REFUSED_AMR).toContain('pwd');
  });
});

describe('describePasskeyRefusal', () => {
  it('names the actual methods, so one log line fixes a wrong constant', () => {
    // The remedy for the one thing this module could not verify against a live
    // tenant: if Auth0 emits something PASSKEY_AMR does not list, the log says
    // what it was.
    const line = describePasskeyRefusal(['pop', 'mfa']);
    expect(line).toContain('pop');
    expect(line).toContain('mfa');
    expect(line).toContain('swk');
    expect(line).toContain('hwk');
  });

  it('distinguishes a refused method from a missing one', () => {
    expect(describePasskeyRefusal(['pwd'])).toContain('refused method');
    expect(describePasskeyRefusal(['fed'])).toContain('carries none of');
  });

  it('says so when the claim is not a list at all', () => {
    expect(describePasskeyRefusal(undefined)).toContain('no usable amr');
    expect(describePasskeyRefusal('swk')).toContain('no usable amr');
    expect(describePasskeyRefusal([])).toContain('no usable amr');
  });

  it('agrees with the decision on every input the decision refuses', () => {
    // The two functions narrow the claim through the same helper, and this is
    // what says so. A refusal message that describes a DIFFERENT claim from the
    // one that was refused is worse than no message: it sends the reader to the
    // wrong line.
    const inputs: unknown[] = [undefined, null, [], 'swk', 42, ['pwd'], ['fed'], ['swk', 1]];
    for (const amr of inputs) {
      expect(isPasskeyAuthentication(amr), JSON.stringify(amr)).toBe(false);
      expect(describePasskeyRefusal(amr), JSON.stringify(amr)).not.toBe('');
    }
  });
});
