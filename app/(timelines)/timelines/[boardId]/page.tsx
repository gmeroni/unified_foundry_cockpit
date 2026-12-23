// /timelines/[boardId]: one board. `params` is a Promise in Next 16.
//
// THE TITLE IS STATIC AND THE BOARD'S NAME IS SET BY THE CLIENT once the board has
// loaded: a name read here would be a second database read for a header that the
// store's own load is already fetching.

import type { Metadata } from 'next';
import { BoardPage } from '@/features/timelines/board/BoardPage';
import { refuseUnless } from '../../guard-page';

export const metadata: Metadata = { title: 'Project Planning' };

export default async function TimelinesBoard({ params }: { params: Promise<{ boardId: string }> }) {
  const refused = await refuseUnless('project_planning', 'view');
  if (refused !== null) return refused;
  const { boardId } = await params;
  return <BoardPage boardId={boardId} />;
}
