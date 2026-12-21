// The admin panel's body parser: three single-change shapes, and nothing else.
//
// THE RULE UNDER TEST IS "ONE CHANGE": `sub` plus `admin`, plus `revoked`, or
// plus the `page`/`level` pair. Two changes in one body would need an order, and
// the order decides whether the last-admin guard fires, so the parser refuses
// every combination.

import { describe, expect, it } from 'vitest';
import { INVALID_EDIT, INVALID_TARGET, parseAdminEdit, parseAdminTarget } from './adminWire.ts';
import { PAGE_LEVELS, PAGES } from './pageAccess.ts';

describe('parseAdminEdit', () => {
  it('parses an admin change both ways', () => {
    expect(parseAdminEdit('{"sub":"auth0|a","admin":true}')).toEqual({
      ok: true,
      request: { sub: 'auth0|a', edit: { kind: 'admin', admin: true } },
    });
    expect(parseAdminEdit('{"sub":"auth0|a","admin":false}')).toEqual({
      ok: true,
      request: { sub: 'auth0|a', edit: { kind: 'admin', admin: false } },
    });
  });

  it('parses a revoke change', () => {
    expect(parseAdminEdit('{"sub":"auth0|a","revoked":true}')).toEqual({
      ok: true,
      request: { sub: 'auth0|a', edit: { kind: 'revoked', revoked: true } },
    });
  });

  it('parses every page at every level, with the sub trimmed', () => {
    for (const page of PAGES) {
      for (const level of PAGE_LEVELS) {
        const body = JSON.stringify({ sub: ' auth0|a ', page, level });
        expect(parseAdminEdit(body)).toEqual({
          ok: true,
          request: { sub: 'auth0|a', edit: { kind: 'page', page, level } },
        });
      }
    }
  });

  const REFUSED: Array<[string, string]> = [
    ['an unknown page', '{"sub":"auth0|a","page":"admin","level":"view"}'],
    ['a case-folded page', '{"sub":"auth0|a","page":"Team","level":"view"}'],
    ['an unknown level', '{"sub":"auth0|a","page":"team","level":"write"}'],
    ['a case-folded level', '{"sub":"auth0|a","page":"team","level":"Edit"}'],
    ['a boolean level', '{"sub":"auth0|a","page":"team","level":true}'],
    ['a null level', '{"sub":"auth0|a","page":"team","level":null}'],
    ['an object page', '{"sub":"auth0|a","page":{"toString":1},"level":"view"}'],
    ['a page without a level', '{"sub":"auth0|a","page":"team"}'],
    ['a level without a page', '{"sub":"auth0|a","level":"view"}'],
    ['a page edit with an extra key', '{"sub":"auth0|a","page":"team","level":"view","x":1}'],
    ['a page edit with revoked', '{"sub":"auth0|a","page":"team","level":"view","revoked":true}'],
    ['a page edit with admin', '{"sub":"auth0|a","page":"team","level":"view","admin":true}'],
    ['a combined admin and revoked body', '{"sub":"auth0|a","admin":true,"revoked":false}'],
    ['a string admin flag', '{"sub":"auth0|a","admin":"true"}'],
    ['a numeric revoked flag', '{"sub":"auth0|a","revoked":1}'],
    // The shapes this endpoint used to take. Accepting either would be a control
    // that changes a column nothing reads any more.
    ['the old role shape', '{"sub":"auth0|a","role":"editor"}'],
    ['the old Timelines shape', '{"sub":"auth0|a","timelines":"read"}'],
    ['no change key', '{"sub":"auth0|a"}'],
    ['no sub', '{"page":"team","level":"view"}'],
    ['an empty sub', '{"sub":"","admin":true}'],
    ['not JSON', 'nope'],
    ['an array', '[]'],
  ];
  for (const [name, body] of REFUSED) {
    it(`refuses ${name} with the one sentence`, () => {
      expect(parseAdminEdit(body)).toEqual({ ok: false, error: INVALID_EDIT });
    });
  }

  it('names every page and level in the contract sentence, and quotes no input', () => {
    for (const page of PAGES) expect(INVALID_EDIT).toContain(`"${page}"`);
    expect(INVALID_EDIT).toContain('"none"|"view"|"edit"');
    expect(INVALID_EDIT).not.toContain('"role"');
    const refused = parseAdminEdit('{"sub":"auth0|a","page":"<script>","level":"view"}');
    expect(JSON.stringify(refused)).not.toContain('script');
  });
});

describe('parseAdminTarget', () => {
  it('accepts the sub alone and refuses a change key beside it', () => {
    expect(parseAdminTarget('{"sub":"auth0|a"}')).toEqual({ ok: true, sub: 'auth0|a' });
    expect(parseAdminTarget('{"sub":"auth0|a","admin":false}')).toEqual({
      ok: false,
      error: INVALID_TARGET,
    });
  });
});
