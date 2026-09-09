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
// "run npm run push:live".
//
// So there are two shapes to check and the second is the one that regresses
// quietly: with no remedy, nothing beyond the reference may appear.

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BootFailed, BootPending } from './Boot';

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
    render(
      <BootFailed
        reference="4F2A1B"
        remedy="This database is empty. Load the dataset explicitly with `npm run push:live`."
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('npm run push:live');
  });

  it('says NOTHING but the reference when there is no remedy', () => {
    // The assertion that catches a well-meaning "just show the error, it helps
    // debugging" edit. `remedy` is the ONLY channel for text about a specific
    // failure, and server/state.ts sets it for exactly one; a driver message
    // reaching this component has to have come through some other prop, and this
    // is what would notice.
    render(<BootFailed reference="4F2A1B" />);
    const alert = screen.getByRole('alert');
    expect(alert).not.toHaveTextContent('push:live');
    // Nothing that looks like a connection target. Standing in for the shapes a
    // driver error actually contains -- `ep-cool-name-123.eu-central-1.aws.neon.tech`,
    // `postgres://user:pw@host/db`, `C:\...\data\pgdata` -- rather than for one
    // literal message, because the point is the category.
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
