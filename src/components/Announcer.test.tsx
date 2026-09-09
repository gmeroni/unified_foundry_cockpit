// The app's polite live region: present before it is needed, and single-voiced.
//
// EVERY ASSERTION HERE IS ABOUT A WAY LIVE REGIONS SILENTLY DO NOTHING. None of
// them can be caught by looking at the page, which is the whole problem with
// this corner of accessibility: the broken version and the working version
// render identically, and the difference only exists in a screen reader that
// nobody on the team is running. So the properties get pinned instead.

import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Announcer } from './Announcer';
import { announce, onAnnounce } from './announce';

describe('Announcer', () => {
  it('is in the DOM and idle BEFORE anything is announced', () => {
    // The classic failure: mount the region in the same commit as its first
    // message and assistive tech has nothing to observe a mutation on, so the
    // message is never spoken. Rendering an empty region up front is the fix,
    // and it looks exactly like rendering nothing.
    render(<Announcer />);
    const region = screen.getByRole('status');
    expect(region).toBeInTheDocument();
    expect(region).toHaveTextContent('');
  });

  it('is polite and atomic, so it waits its turn and is read whole', () => {
    render(<Announcer />);
    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveAttribute('aria-atomic', 'true');
    // BOTH ARE PINNED AS EXPLICIT ATTRIBUTES, and the reason is narrower than
    // this test's first comment claimed. `role="status"` already implies polite
    // AND atomic, so removing either attribute would not change a conforming
    // reader's behaviour — the regression these guard is a well-meant
    // `aria-live="assertive"` (which would interrupt the user mid-sentence for a
    // filter change) or an `aria-atomic="false"`, both of which OVERRIDE the
    // role. Spelling the defaults out is what makes an override visible in a
    // diff, and what covers the older combinations that read the implicit values
    // inconsistently.
  });

  it('carries what was announced', () => {
    render(<Announcer />);
    act(() => announce('Q3 2026 selected. Project Estimates updated.'));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Q3 2026 selected. Project Estimates updated.',
    );
  });

  it('REPLACES the previous message rather than stacking them', () => {
    // An appending region re-reads its whole history on every update, so the
    // fifth quarter change would read out the previous four.
    render(<Announcer />);
    act(() => announce('Q1 2026 selected. Cockpit updated.'));
    act(() => announce('Q2 2026 selected. Cockpit updated.'));

    const region = screen.getByRole('status');
    expect(region).toHaveTextContent('Q2 2026 selected. Cockpit updated.');
    expect(region.textContent).not.toContain('Q1 2026');
  });

  it('carries the class that hides it, and does not hide it in the markup instead', () => {
    // WHAT THIS CAN AND CANNOT CHECK, written down because the first version of
    // this test claimed the half it cannot. jsdom loads no stylesheet, so nothing
    // in this file can see whether `.sr-live` hides the region the safe way — it
    // would pass exactly as green if the rule said `display: none`, which is the
    // failure it was supposedly catching. The reason lives beside the rule in
    // AppShell.css; that comment is the other half of this contract.
    //
    // What IS in reach is the markup. Hiding a live region from the
    // accessibility tree in JSX is the same bug by the shorter route, and
    // getByRole does exclude `aria-hidden` and `hidden` subtrees.
    render(<Announcer />);
    const region = screen.getByRole('status');
    expect(region).toHaveClass('sr-live');
    expect(region).not.toHaveAttribute('aria-hidden');
    expect(region).not.toHaveAttribute('hidden');
  });

  it('stops delivering to a listener that has unsubscribed', () => {
    // THE EMITTER'S CONTRACT, tested here rather than through the component, and
    // the reason is a test that used to sit in this slot: "unmount, announce,
    // expect no error". It passed with <Announcer />'s effect cleanup DELETED —
    // the falsification pass caught it — because a setState on an unmounted
    // component is a silent no-op in React 19. There is no symptom for a
    // rendered test to find.
    //
    // So the assertion moves to the thing the cleanup actually depends on. If
    // `onAnnounce` ever returned something that does not detach the listener,
    // this fails and the component's `useEffect(() => onAnnounce(setMessage))`
    // becomes a leak — one that AppShell, which mounts exactly one Announcer for
    // the life of the page, would never show.
    const seen: string[] = [];
    const off = onAnnounce((m) => seen.push(m));
    announce('while subscribed');
    off();
    announce('after unsubscribing');
    expect(seen).toEqual(['while subscribed']);
  });

  it('survives an announcement with nothing mounted to hear it', () => {
    // The emitter is a module singleton that outlives every component, and the
    // Demand view announces from an effect. A route change that unmounts the
    // shell mid-flight must not turn that into a throw.
    const { unmount } = render(<Announcer />);
    unmount();
    expect(() => announce('nobody is listening')).not.toThrow();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
