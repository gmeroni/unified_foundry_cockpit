// /timelines: the board list and the portfolio view.
//
// THE PAGE CHECKS FOR ITSELF (guard-page.tsx), above anything it renders.

import type { Metadata } from 'next';
import { HomePage } from '@/features/timelines/home/HomePage';
import { refuseUnless } from '../guard-page';

export const metadata: Metadata = { title: 'Project Planning' };

export default async function TimelinesHome() {
  const refused = await refuseUnless('project_planning', 'view');
  if (refused !== null) return refused;
  return <HomePage />;
}
