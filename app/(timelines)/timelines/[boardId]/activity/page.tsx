// /timelines/[boardId]/activity: the board's change history.

import type { Metadata } from 'next';
import { ActivityPage } from '@/features/timelines/activity/ActivityPage';
import { refuseUnless } from '../../../guard-page';

export const metadata: Metadata = { title: 'Project Planning activity' };

export default async function TimelinesActivity({
  params,
}: {
  params: Promise<{ boardId: string }>;
}) {
  const refused = await refuseUnless('project_planning', 'view');
  if (refused !== null) return refused;
  const { boardId } = await params;
  return <ActivityPage boardId={boardId} />;
}
