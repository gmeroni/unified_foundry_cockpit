// What the app's live region SAYS about a remote adoption.
//
// This is the only live region the app has for prose (ui/Toast.tsx), which makes
// it the only route by which a screen-reader user is told anything at all about
// a save. <SaveStatus /> is deliberately not one — its header argues that at
// length — so a wrong word here is not a cosmetic problem, it is the whole of
// what one class of user learns.
//
// THE BUG THIS FILE EXISTS FOR: `adopted-remote` was reported with the mild
// "Refreshed — another window changed the data." for every `remote-change`,
// including the ones that overwrote an edit the user had just typed and could
// still see on screen. The indicator beside it said "Edit lost". A sighted user
// got the truth; a screen-reader user got housekeeping. The event carries
// `discarded` now, and these two tests are the fork.
//
// DRIVEN THROUGH THE REAL MODULE, not by handing the component an event: the
// question is whether persistence.ts sets `discarded` on the paths that matter,
// and a test that emitted its own event would answer a different one.

import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PersistenceStatus } from './PersistenceStatus';
import { ToastProvider } from './ui';
import { initAutosave, saveToServer } from '@/state/persistence';
import { useStore } from '@/state/store';

/** Let the promise chains inside a pull run to completion under fake timers. */
async function settle(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}

/**
 * A server ahead of this tab, so regaining focus makes it pull.
 *
 * THE REVISION HAS TO KEEP CLIMBING ACROSS TESTS. persistence.ts's `revision` is
 * module state and vitest isolates per FILE, so the first test's adoption leaves
 * it at whatever the server last said -- and a second test offering the same
 * number is not "ahead", `pullIfBehind` does nothing, and the test fails with an
 * empty toast region for a reason that has nothing to do with the component.
 *
 * Duck-typed rather than real `Response`s for the reason autosave.test.tsx gives:
 * under fake timers a genuine `res.text()` can need a macrotask to drain.
 */
let serverRevision = 0;
function serverAheadOfUs(): void {
  serverRevision += 100;
  const rev = String(serverRevision);
  const snapshot = () => ({ ...useStore.getState().data });
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (method === 'HEAD') {
      return Promise.resolve({
        status: 200,
        ok: true,
        headers: new Headers({ 'X-State-Revision': rev }),
      } as unknown as Response);
    }
    if (method === 'PUT') {
      return Promise.resolve({
        status: 200,
        ok: true,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: () => Promise.resolve({ revision: serverRevision }),
      } as unknown as Response);
    }
    return Promise.resolve({
      status: 200,
      ok: true,
      headers: new Headers({
        'Content-Type': 'application/json',
        'X-State-Revision': rev,
      }),
      text: () => Promise.resolve(JSON.stringify(snapshot())),
    } as unknown as Response);
  });
}

/** A server that refuses the PUT with `status`, for the prose-only tests. */
function serverRefuses(status: number): void {
  vi.stubGlobal('fetch', () =>
    Promise.resolve({
      status,
      ok: false,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: () => Promise.resolve({ error: 'refused' }),
    } as unknown as Response),
  );
}

describe('PersistenceStatus, on a remote adoption', () => {
  let stopAutosave: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    serverAheadOfUs();
  });

  afterEach(() => {
    stopAutosave?.();
    stopAutosave = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function renderStatus() {
    return render(
      <ToastProvider>
        <PersistenceStatus />
      </ToastProvider>,
    );
  }

  /** Make the tab notice it is behind, the way regaining focus does. */
  async function remoteChangeArrives(): Promise<void> {
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await settle();
    });
  }

  it('calls it housekeeping when nothing of the user’s was pending', async () => {
    // The benign case, and the reason the strong copy has to be conditional
    // rather than always-on: another window saved, this one caught up, and the
    // user has nothing to re-enter. Crying "re-apply your last edit" at every
    // background sync is how a warning stops being read.
    renderStatus();
    stopAutosave = initAutosave();
    await remoteChangeArrives();

    expect(screen.getByText(/Refreshed/)).toBeInTheDocument();
    expect(screen.queryByText(/Re-apply your last edit/)).not.toBeInTheDocument();
  });

  it('punctuates a message that already ends in a full stop, and one that does not', async () => {
    // The toast used to render `{event.message}.` unconditionally, and the
    // messages in persistence.ts are whole sentences because <SaveStatus />
    // shows them as prose — so the expired-session toast read "…that would
    // discard it.. Your work is still in this browser". Small, and the kind of
    // small that makes a user distrust the rest of the sentence.
    //
    // BOTH DIRECTIONS, because "never append" is just as wrong: `server
    // responded 500` carries no punctuation of its own.
    serverRefuses(401);
    const { unmount } = renderStatus();
    await act(async () => {
      void saveToServer(useStore.getState().data);
      await settle();
    });
    // An error toast's message is its own role="alert" span now (Toast.tsx),
    // not a status region around the whole stack: errors persist until dismissed.
    const withOwnStop = screen.getByRole('alert').textContent ?? '';
    expect(withOwnStop).toContain('do not reload, that would discard it.');
    expect(withOwnStop).not.toContain('..');
    unmount();

    serverRefuses(500);
    renderStatus();
    await act(async () => {
      void saveToServer(useStore.getState().data);
      await settle();
    });
    expect(screen.getByRole('alert').textContent).toContain('server responded 500. Your work');
  });

  it('says the edit is gone when the adoption overwrote a pending one', async () => {
    // The case that was announced as "Refreshed". The edit is inside the
    // debounce window -- typed, shown, and stored nowhere -- when the other
    // window's revision lands, and `replaceAll` overwrites it. Identical loss to
    // a 409, and now identical words.
    renderStatus();
    stopAutosave = initAutosave();

    // An edit, left mid-burst on purpose: the debounce has not fired, so this is
    // work that exists only in this tab's memory.
    useStore.setState({ data: { ...useStore.getState().data } });
    await remoteChangeArrives();

    expect(screen.getByText(/Re-apply your last edit/)).toBeInTheDocument();
    expect(screen.queryByText(/^Refreshed/)).not.toBeInTheDocument();
  });
});
