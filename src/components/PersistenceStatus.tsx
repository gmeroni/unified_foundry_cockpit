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
export function PersistenceStatus() {
  const toast = useToast();

  useEffect(
    () =>
      onPersistenceEvent((event) => {
        switch (event.kind) {
          case 'save-failed':
            toast.show(
              <>
                <strong>Not saved</strong> — {event.message}. Your work is still in this browser;
                export a backup if it keeps failing.
              </>,
              'error',
            );
            break;
          case 'save-recovered':
            toast.show('Saved — the connection to the project store is back.', 'success');
            break;
          case 'adopted-remote':
            toast.show(
              event.reason === 'conflict' ? (
                <>
                  <strong>Another window saved first</strong> — this one has been refreshed with the
                  newer data. Re-apply your last edit.
                </>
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
