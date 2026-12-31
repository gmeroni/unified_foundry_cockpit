import { useEffect } from 'react';
import { useToast } from './ui';
import { onPersistenceEvent } from '@/state/persistence';

/**
 * Turns persistence events into toasts. Renders nothing.
 *
 * Saving happens in a module (state/persistence.ts), which cannot reach the
 * toast context, so it emits and this bridges. Before this existed a failed
 * write was discarded silently while the Data view kept reporting the snapshot
 * as saved — and the next boot let the server copy win, discarding the newer
 * local one. Mount it inside ToastProvider.
 */
/**
 * Punctuate a message that may already be punctuated.
 *
 * The messages in persistence.ts are whole sentences, because <SaveStatus />
 * renders them as prose. This component used to append a full stop to every one
 * of them, which read "…that would discard it.. Your work is still…".
 */
function sentence(message: string): string {
  return /[.!?]$/.test(message) ? message : `${message}.`;
}

export function PersistenceStatus() {
  const toast = useToast();

  useEffect(
    () =>
      onPersistenceEvent((event) => {
        switch (event.kind) {
          case 'save-failed':
            toast.show(
              <>
                <strong>Not saved</strong> — {sentence(event.message)} Your work is still in this
                browser; export a backup if it keeps failing.
              </>,
              'error',
            );
            break;
          case 'save-recovered':
            toast.show('Saved — the connection to the project store is back.', 'success');
            break;
          case 'adopted-remote':
            // `discarded` AND NOT JUST `reason`. A `remote-change` that lands on
            // an idle tab is housekeeping; one that lands on a pending edit
            // destroyed work the user is looking at, and this is the app's only
            // LIVE region — so reporting that with the mild copy meant a
            // screen-reader user heard "Refreshed" for a lost edit while the
            // indicator beside it read "Edit lost". Same words as the 409 now,
            // because it is the same loss.
            // `historyCleared`: the undo steps were states the server no longer
            // holds, so they are gone (src/state/history.ts), and saying so
            // here is what keeps a disabled Undo button from being a mystery.
            toast.show(
              event.reason === 'conflict' || event.discarded ? (
                <>
                  <strong>Another window saved first</strong> — this one has been refreshed with the
                  newer data. Re-apply your last edit.
                  {event.historyCleared ? ' Undo history cleared.' : null}
                </>
              ) : event.historyCleared ? (
                'Plan updated by someone else: undo history cleared.'
              ) : (
                'Refreshed — another window changed the data.'
              ),
              'info',
            );
            break;
        }
      }),
    [toast],
  );

  return null;
}
