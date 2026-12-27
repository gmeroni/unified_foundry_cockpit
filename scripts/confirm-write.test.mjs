// The write-confirmation helper is the last thing between a pulled `.env.local`
// (which holds the PRODUCTION DATABASE_URL) and a script that writes to it, so
// the cases that matter are the refusals.

import { describe, expect, it } from 'vitest';
import { confirmWrite, describeTarget } from './confirm-write.mjs';

const URL_ = 'postgres://user:secret@ep-cool-123.eu-central-1.aws.neon.tech/neondb?sslmode=require';

describe('describeTarget', () => {
  it('names host and database and never the password', () => {
    const t = describeTarget(URL_);
    expect(t).toEqual({ host: 'ep-cool-123.eu-central-1.aws.neon.tech', database: 'neondb' });
    expect(JSON.stringify(t)).not.toContain('secret');
  });
  it('survives an unparseable url', () => {
    expect(describeTarget('not a url')).toEqual({ host: '(unparseable)', database: '(unknown)' });
  });
});

describe('confirmWrite', () => {
  const run = (opts) => {
    const out = [];
    return confirmWrite({ url: URL_, write: (s) => out.push(s), ...opts }).then((ok) => ({
      ok,
      out: out.join(''),
    }));
  };

  it('always prints the target, even with --yes', async () => {
    const r = await run({ yes: true, isTTY: false });
    expect(r.ok).toBe(true);
    expect(r.out).toContain('ep-cool-123.eu-central-1.aws.neon.tech');
    expect(r.out).toContain('neondb');
    expect(r.out).not.toContain('secret');
  });
  it('refuses without --yes when there is no terminal', async () => {
    const r = await run({ yes: false, isTTY: false });
    expect(r.ok).toBe(false);
    expect(r.out).toContain('--yes');
  });
  it('accepts y and Y at the prompt', async () => {
    for (const a of ['y', 'Y', ' yes ']) {
      expect((await run({ yes: false, isTTY: true, ask: async () => a })).ok).toBe(true);
    }
  });
  it('refuses anything else, including an empty answer', async () => {
    for (const a of ['', 'n', 'no', 'maybe', 'sure']) {
      expect((await run({ yes: false, isTTY: true, ask: async () => a })).ok).toBe(false);
    }
  });
});
