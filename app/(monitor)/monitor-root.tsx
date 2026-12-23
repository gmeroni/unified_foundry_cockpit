'use client';

// The client root of the Delivery Monitor pages: the toast region, the shared top
// bar with the Monitor's own save indicator, and the feed both pages read.
//
// THE FEED SITS HERE, above the pages, so moving between /plans and
// /plans/settings keeps it and its queue of unsaved changes: a factor changed on
// the settings page is the factor the burn uses when you go back.
//
// A TOAST REGION OF ITS OWN. The cockpit's lives in app/app-tree.tsx, which this
// group does not mount, and the DevOps import (features/plans/ImportDrop.tsx)
// reports through `useToast`. Outermost, as in the cockpit, so the bar and both
// pages share one region.

import type { ReactNode } from 'react';
import { ShellFrame } from '@/components/topnav/ShellFrame';
import { ToastProvider } from '@/components/ui';
import type { PageGrants } from '@/domain/pages';
import { MonitorFeedProvider, MonitorSaveStatus } from '@/state/monitorFeed';

export function MonitorRoot({
  pages,
  isAdmin,
  children,
}: {
  /** The person's level on every page, for the bar's links. A hint: every page re-checks. */
  pages: PageGrants;
  /** The person is an administrator: the Administration icon is offered. */
  isAdmin: boolean;
  children: ReactNode;
}) {
  return (
    <ToastProvider>
      <MonitorFeedProvider>
        <ShellFrame perms={{ pages, admin: isAdmin }} status={<MonitorSaveStatus />}>
          {children}
        </ShellFrame>
      </MonitorFeedProvider>
    </ToastProvider>
  );
}
