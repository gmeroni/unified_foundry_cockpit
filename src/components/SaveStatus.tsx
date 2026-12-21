import { useEffect, useState } from 'react';
import {
  onPersistenceEvent,
  saveNow,
  NOT_PERMITTED_MESSAGE,
  SIGNED_OUT_MESSAGE,
  STALE_CONFLICT_MESSAGE,
  type PersistenceEvent,
} from '@/state/persistence';

/**
 * The save indicator in the top nav: saving · saved · conflict · offline.
 *
 * WHY IT HAD TO EXIST. Saving used to be a write to a file on the same machine
 * and it is now a round trip to Neon. The old silence was defensible when the
 * operation could not plausibly be in flight long enough to notice; it is not
 * defensible now, when it can be slow, can be refused, can be beaten to the
 * commit by another window, and can fail because a cookie quietly expired. The
 * only feedback in the app was a toast on failure — which is to say, the app
 * confirmed nothing and disappeared its own bad news after 3.5 seconds.
 *
 * SEVEN STATES FOR A FOUR-STATE BRIEF, and the extra ones are not scope creep:
 * they are failures persistence.ts ALREADY tells apart and would have had to be
 * flattened to hide. `signed-out` has its own verb (the session, not the
 * network, is what broke, and signing in is what fixes it); `error` is a server
 * that answered — calling a 500 "Offline" would be a plain lie about whose fault
 * it is and about whether waiting will help; and `conflict-stale` is a conflict
 * whose refetch failed, where the ordinary conflict's advice is not merely
 * unhelpful but wrong. Flattening any of them means one state's copy telling the
 * user to do a thing that loses their work in another state.
 *
 * IT IS NOT A LIVE REGION, deliberately, and this is the one decision here worth
 * arguing about. `role="status"` on a save indicator announces "Saving… Saved…
 * Saving… Saved…" over the top of everything a screen-reader user does, several
 * times a minute, forever. The states that genuinely need announcing are the
 * failures, and those reach the toast region through <PersistenceStatus />,
 * which is a live region and is the right one for prose.
 *
 * THAT REST ON AN INVARIANT, and the first version of this comment asserted it
 * without checking: every failure state here must have a `save-failed` or
 * `adopted-remote` behind it. It did not hold. A 409 whose refetch also failed
 * reached `conflict` — "Edit lost", work destroyed — with no prose event at all,
 * so the live region said nothing and this text was the only report of it. The
 * hole is closed in persistence.ts (STALE_CONFLICT_MESSAGE); it is named here
 * because it is this component's argument that depends on it.
 *
 * So this renders as ordinary text, and every state that is not `saving` or
 * `saved` also renders its explanation as text rather than only as a `title`. A
 * tooltip needs a pointer and is not in the accessible name of a plain <div>,
 * and "Edit lost" on its own does not tell anyone what to do about it. The two
 * states that need the user to ACT render a real focusable control, which is
 * what puts them in reach of a keyboard.
 *
 * WHICH ROUTE REACHES WHOM, because "readable on demand" was too comfortable a
 * phrase and hid a gap:
 *
 *   * visible, transient       — the toast (<PersistenceStatus />), 3.5s;
 *   * visible, persistent      — the LABEL only, three words of it;
 *   * pointer, persistent      — the `title`, i.e. the full sentence;
 *   * assistive, persistent    — `.savestate__detail`, the same sentence.
 *
 * The gap was a sighted KEYBOARD-ONLY user, who got the label and the toast and
 * then had no way back to the sentence. Every unsaved state now carries a
 * "Details" button (a toggletip: `aria-expanded`) that shows the same sentence
 * as visible text, `.savestate__detail-open`, beside the label. The hidden
 * `.savestate__detail` stays for assistive tech; the visible copy is
 * `aria-hidden` so it is not read twice.
 *
 * NO RE-RENDER ABOVE ITSELF. It subscribes to persistence.ts directly rather
 * than taking status through a context or the store, so a save cycle re-renders
 * this leaf and nothing else — the same reason PersistenceStatus is a sibling of
 * StateProvider rather than a child of it.
 */

type SaveState =
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'conflict' }
  // A conflict whose refetch ALSO failed, and it is a separate state because the
  // advice inverts. On the ordinary `conflict` the view now holds the winner's
  // data, so "re-apply your last edit" is exactly right. Here the refetch failed:
  // the view still shows THIS tab's version, it is not stored, and retrying 409s
  // forever because `revision` is still the stale one. Both used to render the
  // detail that says the view was refreshed, next to a toast saying it was not.
  | { kind: 'conflict-stale' }
  | { kind: 'offline' }
  | { kind: 'signed-out' }
  // A 403: the server knows who this is and will not let them write. Its own
  // state rather than a flavour of `signed-out`, because the AFFORDANCE
  // differs -- there is no "Sign in" link to offer, and offering one would
  // send a viewer round a loop that ends where it started.
  | { kind: 'not-permitted' }
  | { kind: 'error'; message: string };

/** States in which the user's most recent work is NOT in the project store. */
function isUnsaved(state: SaveState): boolean {
  return state.kind !== 'saving' && state.kind !== 'saved';
}

/**
 * Which flavour of "not saved" a failure is.
 *
 * The message is checked BEFORE `navigator.onLine`, because it is the stronger
 * evidence: SIGNED_OUT_MESSAGE can only have come from a 401/403, which can only
 * have come from a server that answered, whereas `navigator.onLine` is a hint
 * that browsers are widely documented to keep stale. When there is no message to
 * go on, a false `onLine` is still much better than reporting a raw
 * `TypeError: Failed to fetch` to someone whose train went into a tunnel.
 */
function classifyFailure(message: string): SaveState {
  if (message === SIGNED_OUT_MESSAGE) return { kind: 'signed-out' };
  if (message === NOT_PERMITTED_MESSAGE) return { kind: 'not-permitted' };
  if (message === STALE_CONFLICT_MESSAGE) return { kind: 'conflict-stale' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { kind: 'offline' };
  return { kind: 'error', message };
}

function reduce(prev: SaveState, event: PersistenceEvent): SaveState {
  switch (event.kind) {
    case 'save-started':
      return { kind: 'saving' };

    case 'save-settled':
      if (event.outcome === 'saved') return { kind: 'saved' };
      // The stale flavour has already been classified from its prose, and it is
      // the more specific of the two — keep it rather than flattening it back.
      if (event.outcome === 'conflict')
        return prev.kind === 'conflict-stale' ? prev : { kind: 'conflict' };
      // `failed`, and `save-failed` has already run and classified it with a
      // message this event does not carry. Keeping `prev` is both the accurate
      // answer and a no-op re-render (useState bails on Object.is).
      //
      // THE FALLBACK IS UNREACHABLE TODAY, and its first comment claimed
      // otherwise — it pointed at the 409-without-prose path, which returns
      // `conflict` and is handled one line above. Every `failed` outcome in
      // persistence.ts is preceded by a `save-failed`: `saveToServer` emits one
      // on both of its failing exits, and `failWithoutSending` emits the pair
      // together. So this arm is defence against a future emitter that forgets,
      // kept for one reason: the only other default is `saved`, and a wrong
      // "Saved" is the single failure this component exists to prevent. It is
      // not tested, because a test would have to fake an event the module
      // cannot produce, and that test would pass forever whatever the code did.
      return isUnsaved(prev) ? prev : { kind: 'error', message: 'the save did not complete' };

    case 'save-failed':
      return classifyFailure(event.message);

    case 'save-recovered':
      return { kind: 'saved' };

    case 'write-refused':
      // Nothing unsaved is left behind: the store refused the edit before it
      // was made, or took the server's copy back. app/save-refusal.tsx carries
      // the sentence; the save line stays as it was.
      return prev;

    case 'adopted-remote':
      // A plain remote change is usually benign — another window saved, this one
      // caught up, nothing of ours was pending. An adoption that overwrote a
      // pending local edit is the same loss as a 409, reached by the other
      // route, and the user has the same work to re-apply.
      //
      // `discarded` REPLACED `prev.kind === 'saving'` HERE. That proxy was
      // right about the intent and wrong twice over: it read `saving` as "a
      // burst is pending" when a save already on the wire also reads `saving`,
      // and it inherited the suppressed-`save-started` bug, so the very case it
      // was watching for could arrive with `prev` reading "Saved". The event
      // carries the fact now, captured in `adoptServerState` at the one moment
      // it is still knowable.
      return event.reason === 'conflict' || event.discarded
        ? { kind: 'conflict' }
        : { kind: 'saved' };
  }
}

const LABEL: Record<SaveState['kind'], string> = {
  saving: 'Saving…',
  saved: 'Saved',
  conflict: 'Edit lost',
  // NOT "Edit lost": the edit is still on the screen in front of the user, and
  // telling them it is gone while they can see it is how a status indicator
  // stops being believed. It is not stored, which is what this says.
  'conflict-stale': 'Not saved',
  offline: 'Offline',
  'signed-out': 'Signed out',
  // NOT "Signed out", and not "Error". They are signed in, and nothing is
  // broken -- they are a viewer, or awaiting approval, or revoked.
  'not-permitted': 'Not allowed',
  error: 'Not saved',
};

/** The tooltip. `error` is excluded: its detail is the server's own message. */
const DETAIL: Record<Exclude<SaveState['kind'], 'error'>, string> = {
  saving: 'Writing your changes to the project store.',
  saved: 'Every change so far is in the project store.',
  // "Refreshed with their data" is only true on the branch where the refetch
  // worked, which is why the other branch has its own state — this sentence used
  // to be shown for both.
  conflict:
    'Another window saved first, so this view was refreshed with their data. Re-apply your last edit.',
  'conflict-stale': STALE_CONFLICT_MESSAGE,
  offline:
    'No connection to the project store. This change is only in this browser; it is sent automatically when the connection returns.',
  'signed-out': SIGNED_OUT_MESSAGE,
  'not-permitted': NOT_PERMITTED_MESSAGE,
};

export function SaveStatus() {
  const [status, setStatus] = useState<SaveState>({ kind: 'saved' });
  // Set when the user opens the login tab, so returning to this one is read as
  // "they have signed in" and the held snapshot goes back out on its own.
  const [awaitingSignIn, setAwaitingSignIn] = useState(false);
  // The state kind whose detail the user opened. Keyed by kind so a change of
  // state closes it without an effect.
  const [detailFor, setDetailFor] = useState<SaveState['kind'] | null>(null);

  useEffect(() => onPersistenceEvent((event) => setStatus((prev) => reduce(prev, event))), []);

  // Retry the moment the network comes back. Bounded to the offline state on
  // purpose: that state is only ever reached by a save that actually failed, so
  // there is known-unsaved work to send. Firing this on every reconnection
  // regardless would PUT 124 KB for nothing every time a laptop wakes up.
  useEffect(() => {
    if (status.kind !== 'offline') return;
    const onOnline = () => saveNow();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [status.kind]);

  // The other half of the "Sign in" affordance. The link opens /auth/login in a NEW
  // tab precisely so this one keeps the unsaved edit in memory, which leaves the
  // user holding a signed-in session and a tab that still says "Signed out".
  // Coming back to this tab is the signal that they are done, so the snapshot
  // goes out then — no second button, and no polling.
  useEffect(() => {
    if (!awaitingSignIn) return;
    const onFocus = () => {
      setAwaitingSignIn(false);
      saveNow();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [awaitingSignIn]);

  const detail = status.kind === 'error' ? `Not saved — ${status.message}.` : DETAIL[status.kind];

  return (
    <div className={`savestate savestate--${status.kind}`} title={detail}>
      <span className="savestate__dot" aria-hidden="true" />
      <span className="savestate__label">{LABEL[status.kind]}</span>

      {/* The tooltip's text, as text, for the states where the label is not
          self-explanatory. `saving` and `saved` are excluded: they say all there
          is to say, and repeating it would make the steady state — which is on
          screen for hours — the longest thing in the nav to read past. */}
      {isUnsaved(status) && <span className="savestate__detail">{detail}</span>}

      {isUnsaved(status) && (
        <button
          type="button"
          className="savestate__action focus-ring"
          aria-expanded={detailFor === status.kind}
          onClick={() => setDetailFor((k) => (k === status.kind ? null : status.kind))}
        >
          Details
        </button>
      )}
      {isUnsaved(status) && detailFor === status.kind && (
        <span className="savestate__detail-open" aria-hidden="true">
          {detail}
        </span>
      )}

      {status.kind === 'signed-out' && (
        <a
          className="savestate__action focus-ring"
          // `/auth/login`, the Auth0 SDK route, and NOT `/login` -- that page
          // was deleted with the shared password. A stale href here would send
          // somebody holding an unsaved edit to a 404, which is the worst
          // possible moment for one.
          href="/auth/login"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Sign in again in a new tab, keeping this unsaved edit"
          onClick={() => setAwaitingSignIn(true)}
        >
          Sign in
        </a>
      )}

      {(status.kind === 'offline' || status.kind === 'error') && (
        <button
          type="button"
          className="savestate__action focus-ring"
          aria-label="Try saving again now"
          onClick={() => saveNow()}
        >
          Retry
        </button>
      )}
    </div>
  );
}

export default SaveStatus;
