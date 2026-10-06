// What a view's error screen is allowed to say, and what it must not.
//
// THE SAME RULE src/components/Boot.test.tsx PINS FOR BootFailed, applied to
// the boundary that replaces React's default blank screen for the six cockpit
// views: a thrown message can name what broke in terms specific enough to be
// worth screenshotting (a project name, a value, a prop dump), so it must never
// reach the page. Only a reference may -- `error.digest` when Next minted one,
// a locally-minted twin of db/reference.ts's `failureReference()` otherwise.
//
// WHAT THIS FILE CANNOT CHECK: whether `next build` actually gives every
// Server-Component throw a digest, or whether a Client-Component throw truly
// never gets one. That is Next's own behaviour, not this component's, and the
// fast gate's `build` step plus a manual smoke check are where it is verified
// rather than assumed. This file pins what RouteError does with whichever
// shape it is handed.
//
// THIS FILE COVERS THE COMPONENT. app/boundaries.test.tsx covers the six
// modules that call it, and that split matters: every decision a reader
// actually meets -- which heading, whether the panel promises autosave,
// whether it has a router behind it -- is made at a call site, and the one
// user-facing bug this phase found lived there rather than here.
//
// MOST OF THESE TESTS EXIST BECAUSE OF A FALSIFICATION PASS. The
// first eight were written but never run -- vitest.config.ts's jsdom project
// globbed `src/**/*.test.tsx` only, so `vitest run app/` matched nothing and
// exited 1, and this file had never executed once. Once it did run, mutating
// the component eleven times showed which of its comments were load-bearing
// and which were decoration. Five plausible edits left all eight green:
//
//   * defaulting `assureDataIsSafe` to `false`, which at the time silently
//     dropped the "nothing you entered was touched" line from all five
//     in-shell boundaries. `false` is the default NOW -- a later review was
//     right that the claim-making value is the wrong thing to get by
//     forgetting a prop -- but the six pass it explicitly and
//     app/boundaries.test.tsx is what holds them to it;
//   * recomputing the reference on every render, which the component's comment
//     says it deliberately does not do;
//   * logging a digested error a second time, and not logging a client throw
//     at all -- the console line was covered by nothing whatsoever;
//   * ignoring `fullPage`, which is the only thing stopping an in-shell
//     failure from shoving a working nav bar off-screen.
//
// The tests named "..., and a mutation run proved it" below are the five that
// close those gaps. `keeps the reference and the log it names in agreement`
// found a real bug rather than a missing test: see route-error.tsx's note on
// why the minted reference and not the whole `reference` is what is frozen. A
// second pass of thirteen mutations, including one that restores that bug,
// leaves nothing alive.
//
// The remaining new tests are about a claim rather than a mutation.
// app/error.tsx was passing the default `assureDataIsSafe`, so a throw from
// app/no-access/page.tsx told its reader "autosave keeps running underneath it" on
// a page that never opened a store. `never promises autosave to a reader whose
// app never booted` is what keeps the three copies from collapsing back into
// two.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteError } from './route-error';

const SENSITIVE = 'ep-cool-name-123.eu-central-1.aws.neon.tech';

// A second shape, because the header's worry is not only connection strings:
// React puts the failing component's props in the message often enough that a
// dump of one is the realistic leak. Invented values -- nothing from data/.
const PROP_DUMP =
  'Cannot read properties of undefined (reading "rate") in <ProjectCard project={{name:"Northwind Rollout",flexRate:1120}}>';

function thrown(message: string, digest?: string): Error & { digest?: string } {
  const error = new Error(message) as Error & { digest?: string };
  if (digest !== undefined) error.digest = digest;
  return error;
}

/** The reference the panel is currently showing, or '' if it shows none. */
function shownReference(): string {
  return /Reference (\S+)/.exec(screen.getByRole('alert').textContent ?? '')?.[1] ?? '';
}

describe('RouteError', () => {
  // Silenced rather than left to print: the component logs a client throw on
  // purpose, and eight tests' worth of jsdom stack traces on stderr is the kind
  // of noise that hides a real one. Two tests below re-spy and assert on it.
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is an alert, so a screen reader is told rather than left on a blank page', () => {
    render(<RouteError error={thrown('boom')} reset={() => {}} heading="Team Capacity" />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('shows the digest Next minted, and never the message it redacted', () => {
    render(
      <RouteError error={thrown(SENSITIVE, 'REF7Q2')} reset={() => {}} heading="Team Capacity" />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('REF7Q2');
    expect(alert.textContent ?? '').not.toContain(SENSITIVE);
  });

  it('mints its own reference when Next supplied no digest, and still never shows the message', () => {
    // The clock is fixed so the SHAPE can be asserted exactly rather than with
    // a `[0-9A-Z]+` that a plain decimal timestamp also satisfies. Eight
    // base-36 characters is the property db/reference.ts's failureReference()
    // exists for -- short enough to read down a phone line.
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    render(<RouteError error={thrown(SENSITIVE)} reset={() => {}} heading="Team Capacity" />);
    expect(screen.getByRole('alert').textContent ?? '').not.toContain(SENSITIVE);
    expect(shownReference()).toBe('LOYW3V28');
  });

  it('refuses a digest that does not look like one, rather than printing it', () => {
    // The only string this component prints that it did not write. `digest` is
    // opaque when Next minted it and not otherwise, so it is shape-checked
    // first. A rejected digest must ALSO stop the copy pointing at a server log
    // that never saw it, and must fall through to the console line -- which is
    // the whole reason the check and the log are keyed off the same value.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const descriptive = 'flex rate 1120 EUR rejected for project Northwind Rollout';
    render(<RouteError error={thrown('boom', descriptive)} reset={() => {}} heading="X" />);
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).not.toContain('Northwind');
    expect(text).not.toContain('1120');
    expect(text).toContain("this browser's console");
    expect(logged).toHaveBeenCalledOnce();
  });

  it('moves focus to the panel, so the keyboard is not dropped on <body>', () => {
    // The view this replaces is usually where the caret was. Without this,
    // focus falls to <body> and the next Tab restarts at the skip link, so the
    // reader walks the whole top nav to reach a button in front of them.
    render(<RouteError error={thrown('boom')} reset={() => {}} heading="Team Capacity" />);
    expect(screen.getByRole('alert')).toHaveFocus();
  });

  it('leaks no part of a message that dumps the failing component’s props', () => {
    render(<RouteError error={thrown(PROP_DUMP)} reset={() => {}} heading="Project Estimates" />);
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).not.toContain('Northwind');
    expect(text).not.toContain('1120');
    expect(text).not.toContain('ProjectCard');
  });

  it('attributes the reference to the server log only when a digest proves the server saw it', () => {
    const server = render(
      <RouteError error={thrown('boom', 'REF7Q2')} reset={() => {}} heading="X" />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('the server log');
    // Unmounted rather than left standing and indexed with getAllByRole()[1]:
    // vitest.setup.ts's own comment names "Found multiple elements with the
    // role alert" as the failure that reads like a component bug and is not.
    server.unmount();

    render(<RouteError error={thrown('boom')} reset={() => {}} heading="X" />);
    expect(screen.getByRole('alert')).toHaveTextContent("this browser's console");
  });

  it('calls reset() when "Try again" is activated', async () => {
    const user = userEvent.setup();
    const reset = vi.fn();
    render(<RouteError error={thrown('boom')} reset={reset} heading="Team Capacity" />);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(reset).toHaveBeenCalledOnce();
  });

  it('names the view in its heading, as the page’s one h1', () => {
    // Level asserted, not just the text: each view renders exactly one <h1>
    // and AppShell renders none, so this panel inherits that slot when it
    // replaces the view. `toHaveTextContent` alone stayed green when the
    // element became an <h2> or a <div>.
    render(<RouteError error={thrown('boom')} reset={() => {}} heading="Team Capacity" />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Team Capacity hit a bug');
  });

  it('says nothing about the store unless it is told it may', () => {
    render(<RouteError error={thrown('boom')} reset={() => {}} heading="The app" />);
    expect(screen.getByRole('alert')).not.toHaveTextContent('autosave');
  });

  it('promises autosave only when asked to, and a mutation run proved it', () => {
    // Both directions, because asserting the absence without the presence pins
    // half a ternary -- flipping the default left all eight original tests
    // green while silently removing the one sentence the six in-shell
    // boundaries exist to say. The default itself is `false` now: a boundary
    // that forgets this prop should say LESS than it can back, not more.
    // app/boundaries.test.tsx is what holds the six to passing it.
    render(
      <RouteError
        error={thrown('boom')}
        reset={() => {}}
        heading="Team Capacity"
        assureDataIsSafe
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('autosave');
  });

  it('claims the viewport only when nothing survives above it, and a mutation run proved it', () => {
    // app/error.tsx and app/global-error.tsx have no chrome above them, so they
    // centre in 100dvh the way BootFailed does. The six per-route boundaries
    // fire with the top nav still mounted; 100dvh there would push a working
    // nav bar off-screen for a failure that never touched it.
    //
    // THE ASSERTION MOVED FROM AN INLINE STYLE TO A CLASS, and the property
    // under test did not. `minHeight: '100dvh'` used to be an inline object in
    // route-error.tsx; it is now `.state-page` / `.state-page--in-shell` in
    // app/states.css, because five files were each carrying their own copy of
    // the same four declarations. jsdom parses no stylesheet, so `toHaveStyle`
    // can only ever read an inline value -- keeping the old assertion would
    // mean keeping the duplication to satisfy a test runner. The class is now
    // the single place the answer is written, which makes it the honest thing
    // to assert here; whether that class actually resolves to 100dvh is a
    // question for a browser, and the modifier is the one knob either way.
    const inShell = render(<RouteError error={thrown('boom')} reset={() => {}} heading="X" />);
    expect(screen.getByRole('alert').parentElement).toHaveClass('state-page--in-shell');
    inShell.unmount();

    render(<RouteError error={thrown('boom')} reset={() => {}} heading="X" fullPage />);
    const host = screen.getByRole('alert').parentElement;
    expect(host).toHaveClass('state-page');
    expect(host).not.toHaveClass('state-page--in-shell');
  });

  it('keeps one reference for the life of the fallback, and a mutation run proved it', () => {
    // Replacing useState's lazy initialiser with a plain const left all eight
    // original tests green, because mintReference() reads Date.now() and two
    // renders in the same millisecond agree by accident. Moving the clock is
    // what makes the difference observable.
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const view = render(<RouteError error={thrown('boom')} reset={() => {}} heading="A" />);
    const first = shownReference();
    expect(first).not.toBe('');

    now.mockReturnValue(1_900_000_000_000);
    view.rerender(<RouteError error={thrown('boom')} reset={() => {}} heading="B" />);
    expect(shownReference()).toBe(first);
  });

  it('keeps the reference and the log it names in agreement when a second error arrives', () => {
    // Next re-renders this same fallback instance when reset() is followed by
    // another throw, so it can be handed a DIFFERENT error without unmounting.
    // Freezing the whole reference made it disagree with the sentence beside
    // it: a client-minted number, above copy telling the reader the server log
    // explains it. Only the minted half may be frozen.
    const view = render(<RouteError error={thrown('boom')} reset={() => {}} heading="X" />);
    expect(screen.getByRole('alert')).toHaveTextContent("this browser's console");

    view.rerender(<RouteError error={thrown('boom', 'SRVD1GEST')} reset={() => {}} heading="X" />);
    expect(shownReference()).toBe('SRVD1GEST');
    expect(screen.getByRole('alert')).toHaveTextContent('the server log');
  });

  it('writes a client throw to this browser console, which is the only log it has, and a mutation run proved it', () => {
    // Deleting the console line entirely left all eight original tests green.
    // For the six views it is the only record that exists: providers.tsx loads
    // the whole tree with `ssr: false`, so a view throw never touched a server
    // and there is no server log line to point at.
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = thrown(SENSITIVE);
    render(<RouteError error={error} reset={() => {}} heading="Team Capacity" />);
    expect(logged).toHaveBeenCalledOnce();
    expect(logged.mock.calls[0]?.[0]).toContain(shownReference());
    expect(logged.mock.calls[0]?.[1]).toBe(error);
  });

  it('does not re-log an error the server already logged under this digest, and a mutation run proved it', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <RouteError error={thrown(SENSITIVE, 'REF7Q2')} reset={() => {}} heading="Team Capacity" />,
    );
    expect(logged).not.toHaveBeenCalled();
  });

  it('never promises autosave to a reader whose app never booted', () => {
    // app/error.tsx catches app/no-access/page.tsx and a throw from the cockpit
    // layout's own body. Nothing has booted there -- no StateProvider, no
    // store, initAutosave never called -- so neither of the two
    // assureDataIsSafe={false} copies may mention it. This is the assertion
    // that stops a future edit from folding the three copies back into two.
    for (const props of [
      { assureDataIsSafe: false },
      { assureDataIsSafe: false, noRouterContext: true },
    ]) {
      const view = render(
        <RouteError error={thrown('boom')} reset={() => {}} heading="The cockpit" {...props} />,
      );
      const text = screen.getByRole('alert').textContent ?? '';
      expect(text).not.toContain('autosave');
      expect(text).not.toContain('Nothing you have entered');
      view.unmount();
    }
  });

  it('offers the retry it actually has, which differs between the two unbooted boundaries', () => {
    // app/error.tsx wraps reset() in router.refresh(), so "try again" there
    // certainly re-asks the server. app/global-error.tsx is written not to
    // depend on a router being above it at all -- it replaces the layout rather
    // than rendering inside it -- so it cannot promise the same of its retry
    // and points at the reload instead. One string each, keyed off the same
    // prop that swaps the button emphasis, so the copy and the buttons cannot
    // drift apart.
    const root = render(
      <RouteError
        error={thrown('boom')}
        reset={() => {}}
        heading="The cockpit"
        assureDataIsSafe={false}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('re-asks the server');
    root.unmount();

    render(
      <RouteError
        error={thrown('boom')}
        reset={() => {}}
        heading="The app"
        assureDataIsSafe={false}
        noRouterContext
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Reloading is the safest next step');
  });

  it('calls itself a view error only when it is one', () => {
    const inView = render(
      <RouteError
        error={thrown('boom')}
        reset={() => {}}
        heading="Team Capacity"
        assureDataIsSafe
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('View error');
    inView.unmount();

    render(
      <RouteError
        error={thrown('boom')}
        reset={() => {}}
        heading="The cockpit"
        assureDataIsSafe={false}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Page error');
  });

  it('makes reloading the primary action on the boundary with no router behind it', () => {
    // One prop decides four things (see RouteErrorProps): which action is
    // primary, the anchor's label, the body copy, and `<a>` vs next/link. All
    // four are the same question, so they are asserted together -- two
    // booleans that must always agree would be a weaker invariant than one
    // that cannot disagree with itself.
    const inShell = render(<RouteError error={thrown('boom')} reset={() => {}} heading="X" />);
    expect(screen.getByRole('button', { name: /try again/i })).toHaveClass('ui-btn--primary');
    const soft = screen.getByRole('link', { name: /back to the cockpit/i });
    expect(soft).toHaveClass('ui-btn--ghost');
    expect(soft).toHaveAttribute('href', '/');
    inShell.unmount();

    render(
      <RouteError error={thrown('boom')} reset={() => {}} heading="The app" noRouterContext />,
    );
    expect(screen.getByRole('button', { name: /try again/i })).toHaveClass('ui-btn--ghost');
    const hard = screen.getByRole('link', { name: /reload the app/i });
    expect(hard).toHaveClass('ui-btn--primary');
    expect(hard).toHaveAttribute('href', '/');
  });

  it('names no connection target in its own static copy', () => {
    // Mirrors Boot.test.tsx's near-tautological check: this can only fail if
    // RouteError's OWN copy gains a host, a role or a path. No driver message
    // is passed here and none can be -- the message is never rendered at all.
    render(<RouteError error={thrown('boom')} reset={() => {}} heading="Team Capacity" />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent ?? '').not.toMatch(/postgres:\/\/|neon\.tech|@|\\|ECONNREFUSED/);
  });
});
