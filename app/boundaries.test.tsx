// The boundary modules, as opposed to the component they share.
//
// WHY THIS FILE EXISTS. app/route-error.test.tsx covers RouteError thoroughly
// -- nineteen tests, and a mutation run that leaves none of them idle. It
// covers RouteError and nothing else, and every decision that actually reached
// a reader is made at a CALL SITE: which heading, whether the panel claims the
// viewport, whether it promises autosave, whether it has a router behind it.
// The one user-facing bug this phase found lived in exactly that gap.
// app/error.tsx was passing RouteError's default `assureDataIsSafe`, so a
// throw from app/no-access/page.tsx told its reader "autosave keeps running
// underneath it" on a page that had never opened a store -- and with the prop
// tested only through RouteError, flipping that call site back would keep all
// nineteen of those tests green.
//
// So this file renders the default exports and asserts the copy each one
// produces. A test here fails for the reason a reader would complain.
//
// `next/navigation` IS MOCKED FOR ONE REASON. app/error.tsx wraps reset() in
// router.refresh(), because every throw it catches came off a server render and
// this repo does not pin whether reset() alone re-requests the payload.
// `useRouter` needs an App Router context that no unit render provides, so the
// mock supplies one and doubles as the assertion that both halves of the retry
// actually fire.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

import CockpitError from './(cockpit)/error';
import ContractError from './(cockpit)/contract/error';
import DataError from './(cockpit)/data/error';
import DemandError from './(cockpit)/demand/error';
import PlansError from './(cockpit)/plans/error';
import PlansSettingsError from './(cockpit)/plans/settings/error';
import RoadmapError from './(cockpit)/roadmap/error';
import RootError from './error';
import TimelinesError from './(timelines)/error';
import GlobalError from './global-error';

const boom = () => new Error('boom') as Error & { digest?: string };

/** The seven that sit below StateProvider, and the heading each one claims. */
const IN_SHELL = [
  ['(cockpit)/error.tsx', CockpitError, 'The Team page'],
  ['(cockpit)/demand/error.tsx', DemandError, 'Project Estimates'],
  ['(cockpit)/roadmap/error.tsx', RoadmapError, 'Roadmap'],
  ['(cockpit)/contract/error.tsx', ContractError, 'Contract & WOs'],
  ['(cockpit)/plans/error.tsx', PlansError, 'Delivery Monitor'],
  ['(cockpit)/plans/settings/error.tsx', PlansSettingsError, 'Planning settings'],
  ['(cockpit)/data/error.tsx', DataError, 'Financials settings'],
] as const;

describe('the boundary modules', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    refresh.mockReset();
  });

  describe.each(IN_SHELL)('%s', (_file, Boundary, heading) => {
    it('names its own view and promises autosave, which it is the only kind of boundary that may', () => {
      render(<Boundary error={boom()} reset={() => {}} />);
      const alert = screen.getByRole('alert');
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(heading);
      // Passed explicitly at all seven call sites. RouteError defaults it to
      // false so that a boundary which forgets it says LESS, not more.
      expect(alert).toHaveTextContent('autosave');
      expect(alert).toHaveTextContent('View error');
    });

    it('leaves the nav bar on screen, because the nav bar did not fail', () => {
      // These seven fire with AppShell's header still mounted above them. A
      // 100dvh panel here pushes a working nav off-screen; `fullPage` is for
      // the two boundaries that have no chrome left to push.
      //
      // Asserted as a class rather than as an inline `minHeight`, because the
      // declaration moved into app/states.css -- app/route-error.test.tsx's
      // version of this test has the argument. The call-site decision this
      // file exists to pin is unchanged: does this boundary pass `fullPage`.
      render(<Boundary error={boom()} reset={() => {}} />);
      expect(screen.getByRole('alert').parentElement).toHaveClass('state-page--in-shell');
    });

    it('offers an escape hatch that goes to the cockpit and not nowhere', () => {
      // A plain `<a href="/">`, and route-error.tsx's note beside it has the
      // measurement that kept it one rather than next/link: 68.4 KB of client
      // JS on every route, against a loss window autosave closes in 500 ms
      // while StateProvider -- an ancestor of these seven, never unmounted by
      // them -- keeps running.
      render(<Boundary error={boom()} reset={() => {}} />);
      expect(screen.getByRole('link', { name: /back to the cockpit/i })).toHaveAttribute(
        'href',
        '/',
      );
    });
  });

  describe('error.tsx (the root boundary)', () => {
    it('does not name the cockpit, because it also answers for the login page', () => {
      render(<RootError error={boom()} reset={() => {}} />);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('This page hit a bug');
      expect(screen.getByRole('alert')).toHaveTextContent('Page error');
    });

    it('promises no autosave, because two of its three subjects never boot one', () => {
      render(<RootError error={boom()} reset={() => {}} />);
      const text = screen.getByRole('alert').textContent ?? '';
      expect(text).not.toContain('autosave');
      expect(text).not.toContain('Nothing you have entered');
      expect(text).toContain('re-asks the server');
    });

    it('refreshes AND resets, so the retry does not rest on what reset() alone re-fetches', async () => {
      const user = userEvent.setup();
      const reset = vi.fn();
      render(<RootError error={boom()} reset={reset} />);
      await user.click(screen.getByRole('button', { name: /try again/i }));
      expect(refresh).toHaveBeenCalledOnce();
      expect(reset).toHaveBeenCalledOnce();
    });

    it('claims the viewport, having no chrome above it to preserve', () => {
      render(<RootError error={boom()} reset={() => {}} />);
      const host = screen.getByRole('alert').parentElement;
      expect(host).toHaveClass('state-page');
      expect(host).not.toHaveClass('state-page--in-shell');
    });
  });

  describe('(timelines)/error.tsx', () => {
    it('names Project Planning and promises no autosave, because the board queue unmounts with the page', () => {
      render(<TimelinesError error={boom()} reset={() => {}} />);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Project Planning');
      expect(screen.getByRole('alert')).not.toHaveTextContent('autosave');
    });

    it('stays in the shell, because the Project Planning top bar did not fail', () => {
      render(<TimelinesError error={boom()} reset={() => {}} />);
      expect(screen.getByRole('alert').parentElement).toHaveClass('state-page--in-shell');
    });

    it('refreshes AND resets, so Try again re-asks the server', async () => {
      const user = userEvent.setup();
      const reset = vi.fn();
      render(<TimelinesError error={boom()} reset={reset} />);
      await user.click(screen.getByRole('button', { name: /try again/i }));
      expect(refresh).toHaveBeenCalledOnce();
      expect(reset).toHaveBeenCalledOnce();
    });
  });

  describe('global-error.tsx', () => {
    it('points at the reload rather than at a retry it has no router for', () => {
      render(<GlobalError error={boom()} reset={() => {}} />);
      const alert = screen.getByRole('alert');
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('The app hit a bug');
      expect(alert).toHaveTextContent('Reloading is the safest next step');
      expect(alert).not.toHaveTextContent('autosave');
    });

    it('labels its escape hatch a reload, because that is what it is', () => {
      render(<GlobalError error={boom()} reset={() => {}} />);
      expect(screen.getByRole('link', { name: /reload the app/i })).toHaveAttribute('href', '/');
      expect(screen.queryByRole('link', { name: /back to the cockpit/i })).toBeNull();
    });

    it('supplies its own document, since it is replacing the layout that provides one', () => {
      // Asserted against `document.documentElement` and not the render
      // container, and the first draft of this test got that wrong. React 19
      // treats `<html>`, `<head>` and `<body>` as SINGLETONS: it does not
      // create new nodes for them, it applies their props to the ones the
      // document already has. So `container.querySelector('html')` is null
      // even though the element rendered correctly -- which is also the
      // mechanism that makes global-error.tsx work at all, since it has to
      // become the document rather than sit inside one.
      document.documentElement.removeAttribute('lang');
      render(<GlobalError error={boom()} reset={() => {}} />);
      expect(document.documentElement).toHaveAttribute('lang', 'en');
      expect(document.body).toContainElement(screen.getByRole('alert'));
    });
  });
});
