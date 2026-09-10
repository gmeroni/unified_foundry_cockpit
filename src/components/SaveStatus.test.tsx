// What the save indicator claims, and — mostly — what it refuses to claim.
//
// DRIVEN THROUGH THE REAL MACHINERY, not by poking a reducer. Every test below
// stubs `fetch`, calls `saveNow()` and lets state/persistence.ts emit whatever
// it really emits. A reducer test would pin the mapping from an event to a
// label and would have stayed green through the two bugs that actually matter
// here: an event that persistence.ts never emits, and an outcome that emits no
// event at all. The wiring IS the feature.
//
// THE CLASS OF BUG THIS EXISTS FOR is an indicator that says "Saved" when the
// data is not saved. Every assertion is therefore doubled: the state it should
// show, AND the absence of the reassuring one it must not.

import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SaveStatus } from './SaveStatus';
import { initAutosave, saveNow, SIGNED_OUT_MESSAGE } from '@/state/persistence';
import { seedState } from '@/state/seed';

/** A JSON Response, built the way db/api.ts builds one. */
const respond = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

/** PUT answers `putStatus`; a GET always answers 200 with a usable snapshot. */
const serverAnswering = (putStatus: number) => (_url: string, init?: RequestInit) =>
  Promise.resolve(
    (init?.method ?? 'GET') === 'PUT'
      ? respond(putStatus, { error: 'refused', revision: 9 }, { 'X-State-Revision': '9' })
      : respond(200, seedState(), { 'X-State-Revision': '9' }),
  );

/** Run a save to completion inside `act`, so React has flushed before we look. */
async function save(): Promise<void> {
  await act(async () => {
    saveNow();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Pretend the browser knows it is offline. Restored in afterEach. */
function goOffline(): void {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
}

afterEach(() => {
  vi.unstubAllGlobals();
  // `onLine` is defined on the prototype; deleting the own override restores it.
  delete (window.navigator as unknown as Record<string, unknown>).onLine;
});

describe('SaveStatus', () => {
  it('starts by claiming the boot snapshot is saved, because it is', () => {
    // StateProvider adopts the server's snapshot during render, so at mount the
    // store and the store-of-record agree. "Saved" here is a fact, not a guess.
    render(<SaveStatus />);
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('says it is saving while the round trip is open, and stops saying it after', async () => {
    // The whole reason this component exists: a PUT to Neon is slow enough to
    // notice, and the app used to show nothing at all for the duration.
    let release = (): void => {};
    const held = new Promise<Response>((resolve) => {
      release = () => resolve(respond(200, { revision: 3 }));
    });
    vi.stubGlobal('fetch', () => held);

    render(<SaveStatus />);
    act(() => saveNow());
    expect(screen.getByText('Saving…')).toBeInTheDocument();

    await act(async () => {
      release();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('offers a way back in when the session has expired, and does not say saved', async () => {
    // The case SIGNED_OUT_MESSAGE was written for, and the affordance its own
    // comment asked Phase 5 to build.
    vi.stubGlobal('fetch', serverAnswering(401));
    render(<SaveStatus />);
    await save();

    expect(screen.getByText('Signed out')).toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();

    const link = screen.getByRole('link', { name: /sign in again/i });
    // `/auth/login`, the Auth0 SDK route. `/login` was deleted with the shared
    // password, and a stale href would send somebody holding an unsaved edit
    // to a 404 — the worst possible moment for one.
    expect(link).toHaveAttribute('href', '/auth/login');
    // A NEW TAB, and this attribute is the load-bearing part of the fix rather
    // than a detail of it. Navigating THIS tab to the login route discards the
    // very edit the user is being told is recoverable — the store is in memory
    // and the localStorage mirror is never read back — so a same-tab link here
    // would be the bug wearing the fix's clothes.
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('does NOT offer a sign-in link when the server said 403, because it cannot help', async () => {
    // A viewer, a pending account or a revoked one. All three are already
    // signed in; the server knows exactly who they are and has said no. A
    // "Sign in" affordance here sends them round a loop and, worse, implies
    // the refusal is a session problem they can solve themselves.
    vi.stubGlobal('fetch', serverAnswering(403));
    render(<SaveStatus />);
    await save();

    expect(screen.getByText('Not allowed')).toBeInTheDocument();
    expect(screen.queryByText('Signed out')).not.toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /sign in again/i })).not.toBeInTheDocument();
    // And it still says the edit survives, which is the part that matters most.
    expect(screen.getByText(/do not reload/i)).toBeInTheDocument();
  });

  it('blames the network rather than the server when the browser is offline', async () => {
    goOffline();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    render(<SaveStatus />);
    await save();

    expect(screen.getByText('Offline')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try saving again/i })).toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('does NOT blame the network for a server that answered', async () => {
    // The counter-test to the one above. "Offline" tells the user to wait and
    // that their connection is at fault; a 500 is neither, and waiting for a
    // connection that is already up is the one thing that will not help.
    vi.stubGlobal('fetch', serverAnswering(500));
    render(<SaveStatus />);
    await save();

    expect(screen.getByText('Not saved')).toBeInTheDocument();
    expect(screen.queryByText('Offline')).not.toBeInTheDocument();
    expect(screen.queryByText('Signed out')).not.toBeInTheDocument();
  });

  it('reports a lost edit when another window commits first', async () => {
    vi.stubGlobal('fetch', serverAnswering(409));
    render(<SaveStatus />);
    await save();

    expect(screen.getByText('Edit lost')).toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('re-sends the held snapshot when the network comes back', async () => {
    // The `online` listener, which was written and never tested. It is the whole
    // recovery for the offline state: autosave only ever fires on a store
    // CHANGE, so without this the snapshot sits there until the user happens to
    // edit something else.
    goOffline();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    render(<SaveStatus />);
    await save();
    expect(screen.getByText('Offline')).toBeInTheDocument();

    let puts = 0;
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PUT') puts += 1;
      return Promise.resolve(respond(200, { revision: 5 }));
    });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(puts).toBe(1);
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('re-sends the held snapshot on returning from the sign-in tab', async () => {
    // The OTHER half of the "Sign in" affordance, and the half that makes the
    // link worth having: the user comes back to a tab that still says "Signed
    // out" holding an edit the new cookie can now save. Coming back is the
    // signal — no second button, no polling. Asserting the link's href and
    // target, which is all this file used to do, would pass with this deleted.
    vi.stubGlobal('fetch', serverAnswering(401));
    render(<SaveStatus />);
    await save();

    let puts = 0;
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'PUT') puts += 1;
      return Promise.resolve(respond(200, { revision: 6 }));
    });

    // Returning WITHOUT having opened the link must not fire: focus comes back
    // for every alt-tab, and a PUT of 124 KB per window switch is not a feature.
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(puts).toBe(0);

    await act(async () => {
      screen.getByRole('link', { name: /sign in again/i }).click();
    });
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(puts).toBe(1);
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('does not tell the user to re-apply an edit that is still on the screen', async () => {
    // THE THREE-WAY CONTRADICTION. On a 409 whose refetch failed the view was
    // NOT refreshed -- it still shows this tab's version, unsaved. The ordinary
    // conflict's detail ("this view was refreshed with their data. Re-apply your
    // last edit.") was rendered for this branch too, next to a toast saying the
    // opposite, and its advice is actively wrong: retrying 409s forever because
    // `revision` is still stale.
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
      (init?.method ?? 'GET') === 'PUT'
        ? Promise.resolve(respond(409, { error: 'stale' }))
        : Promise.reject(new TypeError('Failed to fetch')),
    );
    render(<SaveStatus />);
    await save();

    expect(screen.getByText('Not saved')).toBeInTheDocument();
    expect(screen.getByText(/could not load their version/)).toBeInTheDocument();
    expect(screen.queryByText(/was refreshed with their data/)).not.toBeInTheDocument();
    // And no Retry, because from here every retry 409s again.
    expect(screen.queryByRole('button', { name: /try saving again/i })).not.toBeInTheDocument();
  });

  it('never sits on "Saving…" when a conflict cannot fetch the winning snapshot', async () => {
    // THE REASON `save-settled` IS EMITTED UNCONDITIONALLY. A 409 makes
    // `adoptServerState` refetch, and when that refetch fails it returns early
    // WITHOUT emitting `adopted-remote` — so the prose events, which are all the
    // indicator had before, describe nothing at all here. An indicator listening
    // only for those would spin forever while the data sat unsaved.
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
      (init?.method ?? 'GET') === 'PUT'
        ? Promise.resolve(respond(409, { error: 'stale' }))
        : Promise.reject(new TypeError('Failed to fetch')),
    );
    render(<SaveStatus />);
    await save();

    expect(screen.queryByText('Saving…')).not.toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
    // "Not saved" and not "Edit lost": the edit is still on the screen here,
    // because the adoption that would have replaced it never happened. What is
    // wrong is that it is not stored — see the test above.
    expect(screen.getByText('Not saved')).toBeInTheDocument();
  });

  it('does not flash "Edit lost" for an edit that was already on the wire', async () => {
    // WHY `adopted-remote` CARRIES `discarded` INSTEAD OF THIS COMPONENT
    // GUESSING FROM `prev`. The guess was `prev.kind === 'saving'`, and `saving`
    // covers two different situations: a burst still sitting in the debounce
    // (where an adoption really does destroy work) and a PUT already on the wire
    // (where it does not — that snapshot either commits or comes back 409, and
    // the 409 path reports itself).
    //
    // This is the second situation. The guess announces a destroyed edit that
    // was in fact saved a moment later, which is the same class of lie as the
    // reassuring copy this whole change exists to remove, pointed the other way.
    // Mutation-tested: swapping `event.discarded` back for the proxy turns the
    // assertion below red and nothing else in the suite notices.
    let releasePut = (): void => {};
    const held = new Promise<Response>((resolve) => {
      releasePut = () => resolve(respond(200, { revision: 500 }));
    });
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method === 'PUT') return held;
      if (method === 'HEAD')
        return Promise.resolve(
          new Response(null, { status: 200, headers: { 'X-State-Revision': '500' } }),
        );
      return Promise.resolve(respond(200, seedState(), { 'X-State-Revision': '500' }));
    });

    // `initAutosave` is what installs the focus revalidation that `remote-change`
    // arrives through; there is no other route to that reason.
    const stopAutosave = initAutosave();
    try {
      render(<SaveStatus />);
      act(() => saveNow());
      expect(screen.getByText('Saving…')).toBeInTheDocument();

      // The other window's revision lands while our PUT is still open.
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(screen.queryByText('Edit lost')).not.toBeInTheDocument();

      await act(async () => {
        releasePut();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(screen.getByText('Saved')).toBeInTheDocument();
    } finally {
      stopAutosave();
    }
  });

  it('is not a live region, so it cannot narrate every keystroke', async () => {
    // A DELIBERATE OMISSION, asserted so it is not "fixed" by someone adding
    // role="status" in good faith. This element changes several times a minute;
    // as a live region it would read "Saving… Saved… Saving…" over the top of
    // whatever a screen-reader user is doing. The states that need announcing
    // are the failures, and every one of them already reaches the toast region
    // through <PersistenceStatus />, which IS live and carries the prose.
    vi.stubGlobal('fetch', serverAnswering(500));
    const { container } = render(<SaveStatus />);
    await save();

    expect(container.querySelector('[aria-live]')).toBeNull();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // …but the failure IS reachable by keyboard, which is what puts it in front
    // of a screen-reader user on their own terms.
    expect(screen.getByRole('button', { name: /try saving again/i })).toBeInTheDocument();
  });

  it('puts the explanation in the DOM, not only in a tooltip', async () => {
    // "Edit lost" is three words and a colour. What to DO about it lived only in
    // the `title`, which needs a pointer and is not part of the accessible name
    // of a plain <div> — so for a keyboard or screen-reader user the actionable
    // half of the worst state in this component did not exist. It renders as
    // text now, hidden visually and only for the states that need it.
    vi.stubGlobal('fetch', serverAnswering(409));
    render(<SaveStatus />);
    await save();

    expect(screen.getByText(/Another window saved first/)).toBeInTheDocument();
  });

  it('does NOT explain the steady state, which needs no explaining', async () => {
    // The counter-test, and the reason this is not simply "always render the
    // detail". "Saved" is on screen for hours at a time; a sentence behind it
    // would make the quietest thing in the nav the longest one to read past.
    vi.stubGlobal('fetch', () => Promise.resolve(respond(200, { revision: 4 })));
    render(<SaveStatus />);
    await save();

    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(screen.queryByText(/Every change so far/)).not.toBeInTheDocument();
  });

  it('keeps the expired-session copy off the reload path', () => {
    // Guards the message this component renders as its tooltip. The old copy
    // told the user to reload, which is precisely what destroys the unsaved
    // edit; if it comes back, the affordance above becomes advice nobody needs
    // and the toast starts contradicting the button next to it.
    // ASSERTED POSITIVELY, because `not.toMatch(/reload the page/i)` -- which is
    // what this was -- happily passes "Reload to sign in again". Requiring the
    // warning is the property; forbidding one phrasing of its opposite is not.
    expect(SIGNED_OUT_MESSAGE).toMatch(/do not reload/i);
    expect(SIGNED_OUT_MESSAGE).toMatch(/sign in/i);
  });
});
