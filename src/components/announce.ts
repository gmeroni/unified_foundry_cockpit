// Politely tell a screen reader that the content it is not looking at changed.
//
// THE HOLE THIS FILLS. Two controls rewrite the whole page without moving focus
// and without changing anything a screen reader is watching: the quarter picker
// on Team and Project Estimates, which re-scopes the page, and the Demand project filter,
// which decides which cards exist. A sighted user sees the page redraw. A screen
// reader user gets silence, and the next thing they read is a different page
// than the one they were on. The only live region under the app shell before
// this was the toast (components/ui/Toast.tsx), and neither of those changes is
// a toast. Boot.tsx has one too, but it lives in front of the shell and is gone
// by the time either control exists.
//
// WHY A MODULE EMITTER AND NOT A CONTEXT. A React context would put the last
// announcement in state above every consumer, so announcing "Q3.26" would
// re-render the subtree that the quarter change is already re-rendering — twice
// the work for a string nobody can see. This is the same shape state/persistence
// .ts uses for exactly the same reason: a plain emitter, and one component that
// bridges it into the DOM. Call sites do not subscribe, do not re-render, and do
// not need a provider above them.
//
// THE SUBSCRIBER IS <Announcer />, and there is one, mounted in AppShell.

type Listener = (message: string) => void;

const listeners = new Set<Listener>();

/** Subscribe to announcements. Returns the unsubscribe fn. */
export function onAnnounce(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Queue `message` for the app's polite live region.
 *
 * Polite, always: every caller is describing something the user themselves just
 * did. `assertive` interrupts whatever is mid-sentence, and there is nothing
 * here urgent enough to earn that. Failures that ARE urgent already go through
 * the toast region (components/ui/Toast.tsx).
 *
 * An identical repeat is still announced (the Announcer clears and re-sets the
 * region), and the region is emptied a few seconds after the last message.
 *
 * Write the message as a whole sentence with the payload FIRST — "Q3 2026
 * selected, …" rather than "Selected: Q3 2026". A polite region is read after
 * whatever the user is doing finishes, often clipped, and the leading words are
 * the ones that survive.
 */
export function announce(message: string): void {
  for (const listener of listeners) listener(message);
}
