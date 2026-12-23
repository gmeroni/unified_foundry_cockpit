// What the boot error is allowed to say, and what it must not.
//
// THE FIRST COMPONENT TEST IN THIS REPO, and it is here rather than somewhere
// more exciting because this is the one component whose CONTENT is a safety
// property. Vitest's jsdom project (vitest.config.ts) has matched nothing until
// now -- `src/**/*.test.tsx` was declared for the day a component needed one.
//
// THE RULE THIS PINS. server/state.ts logs a driver's failure to the SERVER and
// hands the page only a reference, because a driver message names what it could
// not reach -- a Neon endpoint, a role, a path -- and this markup is what ends up
// in a pasted screenshot. Exactly one failure is exempt: the refusal to
// auto-seed a configured database, whose message (`EMPTY_STORE_REMEDY` in
// db/store.ts) is a constant that interpolates nothing and therefore cannot
// carry any of those. It is exempt because it is the only boot failure with an
// action attached, and "quote reference 4F2A1B" is a poor substitute for
// "restore the database".
//
// WHAT THIS FILE CANNOT CHECK, stated because the first version of it claimed
// otherwise. It checks how a remedy RENDERS. It cannot check WHICH failures get
// one -- that decision is `bootError` in server/state.ts, and server/state.test.ts
// is where it is held. Nor can it notice a driver message arriving through some
// future prop: a prop this file does not pass renders nothing, so a test here
// would stay green while the leak shipped. The two assertions it CAN make
// honestly are that `remedy` is the only thing that varies the output, and that
// the component's own static copy names no connection target.

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BootFailed, BootPending } from './Boot';

const REMEDY =
  'This database is empty. Restore it from a Neon point-in-time restore or a Neon branch.';

describe('BootFailed', () => {
  it('is an alert, so a screen reader is told rather than left on a blank page', () => {
    render(<BootFailed reference="4F2A1B" />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('always carries the reference, which is what the server log is keyed by', () => {
    render(<BootFailed reference="4F2A1B" />);
    expect(screen.getByRole('alert')).toHaveTextContent('4F2A1B');
  });

  it('renders the remedy when there is one, so the refusal is actionable', () => {
    render(<BootFailed reference="4F2A1B" remedy={REMEDY} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Neon point-in-time restore');
  });

  it('varies its output by `remedy` and by nothing else', () => {
    // The real assertion of the pair, and the one the first version of this file
    // was reaching for. Render both shapes and diff them: the whole difference
    // between "a failure with an action" and "a failure without one" has to be
    // the remedy text itself. If a later edit makes the no-remedy branch say
    // anything extra -- a status line, a hint, a cause -- the difference stops
    // being exactly the remedy and this fails.
    const { unmount } = render(<BootFailed reference="4F2A1B" />);
    const bare = screen.getByRole('alert').textContent ?? '';
    unmount();

    render(<BootFailed reference="4F2A1B" remedy={REMEDY} />);
    const withRemedy = screen.getByRole('alert').textContent ?? '';

    expect(bare).not.toContain('Neon point-in-time restore');
    expect(withRemedy.replace(REMEDY, '')).toBe(bare);
  });

  it('names no connection target in its own copy', () => {
    // NEAR-TAUTOLOGICAL AND KEPT ANYWAY, with the claim corrected. This can only
    // fail if the component's own static copy gains an `@`, a `postgres://` or a
    // backslash -- it is a copy check, not a redaction check, because no driver
    // message is passed here and none can be. The redaction DECISION lives in
    // `bootError` (server/state.ts) and is held by server/state.test.ts.
    //
    // The patterns stand in for the shapes a driver error actually contains --
    // `ep-cool-name-123.eu-central-1.aws.neon.tech`, `postgres://user:pw@host/db`,
    // `C:\...\data\pgdata` -- so that a plausible-looking addition to the copy
    // ("contact ops@example.com", a sample connection string in a hint) trips it.
    render(<BootFailed reference="4F2A1B" />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent ?? '').not.toMatch(/postgres:\/\/|neon\.tech|@|\\|ECONNREFUSED/);
  });
});

describe('BootPending', () => {
  it('marks itself busy and announces itself, rather than being a blank page', () => {
    // The boot this replaced rendered nothing at all for as long as /api/state
    // took, up to a four-second timeout.
    render(<BootPending />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
