import type { Metadata } from 'next';
// Team, editing a scenario's plan: the gap heatmap and the weekly roster. The
// view switch writes `?view=` onto this path (src/features/team/index.tsx).
import Team from '@/features/team';

export const metadata: Metadata = { title: 'Scenario · Team' };

export default function Page(): React.ReactNode {
  return <Team />;
}
