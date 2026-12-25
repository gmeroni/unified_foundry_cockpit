// /timelines/[boardId]/time-machine: the time machine now lives in a panel beside the
// board, so this address redirects there and old links and bookmarks still land. The
// access gate stays, so a person with no Project Planning access is refused here as
// before (View may browse; restoring needs Edit, which the restore route enforces).

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { refuseUnless } from '../../../guard-page';

export const metadata: Metadata = { title: 'Project Planning time machine' };

export default async function TimelinesTimeMachine({
  params,
  searchParams,
}: {
  params: Promise<{ boardId: string }>;
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const refused = await refuseUnless('project_planning', 'view');
  if (refused !== null) return refused;
  const { boardId } = await params;
  const { from } = await searchParams;
  const query = new URLSearchParams({ panel: 'time-machine' });
  if (typeof from === 'string' && from !== '') query.set('from', from);
  redirect(`/timelines/${encodeURIComponent(boardId)}?${query.toString()}`);
}
