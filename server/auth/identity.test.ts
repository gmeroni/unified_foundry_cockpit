// The row-key rule: production keeps the bare `sub`, other Vercel environments
// namespace it with the tenant. See ./identity.ts.

import { describe, expect, it } from 'vitest';
import { auth0SubOf, identityKey, namespacesIdentities } from './identity.ts';

const PROD_DOMAIN = 'login.example.test';
const PREVIEW_DOMAIN = 'dev-tenant.eu.example.test';
const SUB = 'auth0|000000000000000000000001';

describe('namespacesIdentities', () => {
  it('namespaces preview and development deployments', () => {
    expect(namespacesIdentities({ VERCEL_ENV: 'preview' })).toBe(true);
    expect(namespacesIdentities({ VERCEL_ENV: 'development' })).toBe(true);
  });

  it('never namespaces production, and fails to bare keys when the variable is absent', () => {
    expect(namespacesIdentities({ VERCEL_ENV: 'production' })).toBe(false);
    expect(namespacesIdentities({})).toBe(false);
    expect(namespacesIdentities({ VERCEL_ENV: '' })).toBe(false);
  });
});

describe('identityKey', () => {
  it('leaves a production sub unchanged', () => {
    expect(identityKey(SUB, PROD_DOMAIN, { VERCEL_ENV: 'production' })).toBe(SUB);
  });

  it('binds a preview sub to the tenant that issued it', () => {
    const key = identityKey(SUB, PREVIEW_DOMAIN, { VERCEL_ENV: 'preview' });
    expect(key).toBe(`${PREVIEW_DOMAIN}|${SUB}`);
    // THE PROPERTY: the same `sub` from the preview tenant is a different row
    // from the production one, so it cannot inherit that row's role.
    expect(key).not.toBe(identityKey(SUB, PROD_DOMAIN, { VERCEL_ENV: 'production' }));
  });

  it('cannot be steered into a production key by choosing the sub', () => {
    // Whatever `sub` the preview tenant mints, the key starts with its own
    // hostname, and no real `sub` has a dot before its first `|`.
    for (const sub of [SUB, '', '|', `${PROD_DOMAIN}|${SUB}`]) {
      const key = identityKey(sub, PREVIEW_DOMAIN, { VERCEL_ENV: 'preview' });
      expect(key.startsWith(`${PREVIEW_DOMAIN}|`)).toBe(true);
    }
  });
});

describe('auth0SubOf', () => {
  it('is the identity in production', () => {
    expect(auth0SubOf(SUB, PROD_DOMAIN, { VERCEL_ENV: 'production' })).toBe(SUB);
  });

  it('strips this tenant’s prefix on a namespaced deployment', () => {
    const env = { VERCEL_ENV: 'preview' };
    expect(auth0SubOf(identityKey(SUB, PREVIEW_DOMAIN, env), PREVIEW_DOMAIN, env)).toBe(SUB);
  });

  it('refuses rows that belong to another tenant', () => {
    const env = { VERCEL_ENV: 'preview' };
    expect(auth0SubOf(SUB, PREVIEW_DOMAIN, env)).toBeNull();
    expect(auth0SubOf(`other.example.test|${SUB}`, PREVIEW_DOMAIN, env)).toBeNull();
    expect(auth0SubOf(`${PREVIEW_DOMAIN}|`, PREVIEW_DOMAIN, env)).toBeNull();
  });
});
