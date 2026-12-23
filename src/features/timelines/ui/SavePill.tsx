'use client';

// The board header's save state (design.md §6.13): a pill that says whether the
// work is safe, or the "View only" chip for a reader.
//
// NOT A LIVE REGION, the house argument in SaveStatus.tsx: a pill that flips
// between saving and saved on every edit would chatter. Failures reach people
// through the toast region instead.
//
// BUILT ON `.savestate`'s GEOMETRY, NOT ITS STATES. SaveStatus reads the cockpit's
// persistence events; Timelines has its own queue. The ink and fill pairs are set
// here through the same custom properties `.savestate` already reads.

import type { SaveState } from '@/features/timelines/state';

export interface SavePillProps {
  save: { state: SaveState; pending: number; lastSavedAt: string | null };
  /** The `signed-out` event fired and no save has succeeded since. */
  signedOut?: boolean;
  /** Reader: replaces the pill with the quiet "View only" chip. */
  readOnly?: boolean;
  onRetry(): void;
  signInHref?: string;
}

function CheckMark() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path
        d="M2.5 6.4 5 8.8l4.5-5.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloudOff() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path
        d="M3 9.5h5.2a2 2 0 0 0 .5-3.9A3 3 0 0 0 4 4.6M1.5 1.5l9 9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function savedAtLabel(iso: string | null): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `Saved at ${hh}:${mm}`;
}

export function SavePill({
  save,
  signedOut = false,
  readOnly = false,
  onRetry,
  signInHref = '/auth/login',
}: SavePillProps) {
  if (readOnly) {
    return <span className="savestate tl-save tl-save--reader">View only</span>;
  }
  if (signedOut) {
    return (
      <span className="savestate tl-save tl-save--error">
        <span className="tl-save__text">Not saved: sign in</span>
        <a className="tl-save__action" href={signInHref} target="_blank" rel="noopener noreferrer">
          Sign in
        </a>
      </span>
    );
  }
  switch (save.state) {
    case 'saving':
      return <span className="savestate tl-save tl-save--saving">Saving…</span>;
    case 'offline':
      return (
        <span className="savestate tl-save tl-save--offline">
          <CloudOff />
          <span className="tl-save__text">
            Offline: {save.pending} {save.pending === 1 ? 'change' : 'changes'} waiting
          </span>
        </span>
      );
    case 'error':
      return (
        <span className="savestate tl-save tl-save--error">
          <span className="tl-save__text">Not saved: retrying</span>
          <button type="button" className="tl-save__action" onClick={onRetry}>
            Retry now
          </button>
        </span>
      );
    case 'saved':
      return (
        <span className="savestate tl-save tl-save--saved" title={savedAtLabel(save.lastSavedAt)}>
          <CheckMark />
          <span className="tl-save__text">All changes saved</span>
        </span>
      );
  }
}
