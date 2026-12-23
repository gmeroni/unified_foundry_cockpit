// /timelines/[boardId]/time-machine: the board's versions of the last 30 days
// and the restore (RQ-0004). View may browse; restoring needs Edit, which the
// page hides and the restore route enforces.

import type { Metadata } from 'next';
import { TimeMachinePage } from '@/features/timelines/time-machine/TimeMachinePage';
import { refuseUnless } from '../../../guard-page';

export const metadata: Metadata = { title: 'Project Planning time machine' };

export default async function TimelinesTimeMachine({
  params,
}: {
  params: Promise<{ boardId: string }>;
}) {
  const refused = await refuseUnless('project_planning', 'view');
  if (refused !== null) return refused;
  const { boardId } = await params;
  return <TimeMachinePage boardId={boardId} />;
}
