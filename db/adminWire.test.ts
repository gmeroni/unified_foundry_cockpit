// The admin panel's body parser: three single-change shapes, and nothing else.
//
// THE RULE UNDER TEST IS "EXACTLY TWO KEYS": `sub` plus one change. A role
// change and a Timelines grant in one body would need an order, so the parser
// refuses the combination, as it already does for role + revoked.

import { describe, expect, it } from 'vitest';
import { INVALID_EDIT, INVALID_TARGET, parseAdminEdit, parseAdminTarget } from './adminWire.ts';

describe('parseAdminEdit', () => {
  it('parses a role change', () => {
    expect(parseAdminEdit('{"sub":"auth0|a","role":"editor"}')).toEqual({
      ok: true,
      request: { sub: 'auth0|a', edit: { kind: 'role', role: 'editor' } },
    });
  });

  it('parses a revoke change', () => {
    expect(parseAdminEdit('{"sub":"auth0|a","revoked":true}')).toEqual({
      ok: true,
      request: { sub: 'auth0|a', edit: { kind: 'revoked', revoked: true } },
    });
  });

  for (const level of ['none', 'read', 'write'] as const) {
    it(`parses a Timelines change to ${level}`, () => {
      expect(parseAdminEdit(`{"sub":" auth0|a ","timelines":"${level}"}`)).toEqual({
        ok: true,
        request: { sub: 'auth0|a', edit: { kind: 'timelines', level } },
      });
    });
  }

  const REFUSED: Array<[string, string]> = [
    ['an unknown level', '{"sub":"auth0|a","timelines":"admin"}'],
    ['a case-folded level', '{"sub":"auth0|a","timelines":"Write"}'],
    ['a boolean level', '{"sub":"auth0|a","timelines":true}'],
    ['a null level', '{"sub":"auth0|a","timelines":null}'],
    ['an object level', '{"sub":"auth0|a","timelines":{"toString":1}}'],
    ['a combined role and Timelines body', '{"sub":"auth0|a","role":"viewer","timelines":"read"}'],
    [
      'a combined revoked and Timelines body',
      '{"sub":"auth0|a","revoked":true,"timelines":"read"}',
    ],
    ['a Timelines body with an unknown extra key', '{"sub":"auth0|a","timelines":"read","x":1}'],
    ['an unknown module key', '{"sub":"auth0|a","cockpit":"read"}'],
    ['no change key', '{"sub":"auth0|a"}'],
    ['no sub', '{"timelines":"read"}'],
    ['an empty sub', '{"sub":"","timelines":"read"}'],
    ['not JSON', 'nope'],
    ['an array', '[]'],
  ];
  for (const [name, body] of REFUSED) {
    it(`refuses ${name} with the one sentence`, () => {
      expect(parseAdminEdit(body)).toEqual({ ok: false, error: INVALID_EDIT });
    });
  }

  it('names the Timelines shape in the contract sentence, and quotes no input', () => {
    expect(INVALID_EDIT).toContain('"timelines"');
    expect(INVALID_EDIT).toContain('"none"|"read"|"write"');
    const refused = parseAdminEdit('{"sub":"auth0|a","timelines":"<script>"}');
    expect(JSON.stringify(refused)).not.toContain('script');
  });
});

describe('parseAdminTarget', () => {
  it('accepts the sub alone and refuses a Timelines key beside it', () => {
    expect(parseAdminTarget('{"sub":"auth0|a"}')).toEqual({ ok: true, sub: 'auth0|a' });
    expect(parseAdminTarget('{"sub":"auth0|a","timelines":"read"}')).toEqual({
      ok: false,
      error: INVALID_TARGET,
    });
  });
});
