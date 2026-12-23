'use client';

// The client root of every Timelines page: the shell, the workspace store, the
// page's one toast region and the `.tl-root` wrapper all the module's CSS hangs on.
//
// WORKSPACE ABOVE BOARDS. People, areas and budget groups are loaded once per tab
// and shared by every board view, so the provider sits here, above whatever page
// mounts a BoardProvider.
//
// ONE TOAST REGION, HERE, so Home, People and a board all hear the shared event
// bus through the same `<TlToasts>`; the board registers what "Retry now" does
// while it is open.
//
// A DOWNGRADE TO NONE ends the page. The `permission-changed` event with level
// `none` toasts nothing (design.md §11.5): this asks the server to re-run the page
// guard (`router.refresh()`), which renders the access-refused page, and says so
// in the meantime.

import { useState } from 'react';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { TlAccess } from '@/domain/timelines';
import type { PageGrants } from '@/domain/pages';
import { TimelinesShell } from '@/features/timelines/TimelinesShell';
import { EmptyState } from '@/components/ui';
import { WorkspaceProvider, useTimelinesEvents, useUserPrefs } from '@/features/timelines/state';
import { formatDate } from '@/features/timelines/engine';
import { TlToasts } from '@/features/timelines/ui/TlToasts';
import { TimelinesAccessContext } from '@/features/timelines/hooks/accessContext';

function Body({ access, children }: { access: TlAccess; children: ReactNode }) {
  const router = useRouter();
  const [revoked, setRevoked] = useState(false);
  const { prefs } = useUserPrefs(access.sub);

  useTimelinesEvents((event) => {
    if (event.kind === 'permission-changed' && event.level === 'none') {
      setRevoked(true);
      router.refresh();
    }
  });

  return (
    <TlToasts
      context={{
        signIn: () => {
          window.open('/auth/login', '_blank', 'noopener,noreferrer');
        },
        formatDate: (iso) => formatDate(iso, prefs.dateFormat),
      }}
    >
      <div className="tl-root tl-page">
        {revoked ? (
          <EmptyState
            title="You no longer have access to Project Planning."
            hint="Ask an admin to grant it again. Nothing you saved was lost."
          />
        ) : (
          children
        )}
      </div>
    </TlToasts>
  );
}

export function TimelinesRoot({
  access,
  pages,
  children,
}: {
  access: TlAccess;
  /** The person's level on every page, for the bar's links. A hint: every page re-checks. */
  pages: PageGrants;
  children: ReactNode;
}) {
  return (
    <TimelinesAccessContext.Provider value={access}>
      <TimelinesShell pages={pages} isAdmin={access.admin}>
        <WorkspaceProvider>
          <Body access={access}>{children}</Body>
        </WorkspaceProvider>
      </TimelinesShell>
    </TimelinesAccessContext.Provider>
  );
}
