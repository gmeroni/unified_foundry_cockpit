import type { Metadata } from 'next';
// One scenario against the live plan, and Apply. Quotations View to see it; the
// apply button needs Quotations Edit, and the live save it makes is checked
// against every page it touches (docs/design/2026-12-scenarios.md).
import { GuardedPage } from '../../../guarded-page';
import { ScenarioCompare } from '@/features/scenarios';

export const metadata: Metadata = { title: 'Scenario' };

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.ReactNode> {
  const { id } = await params;
  return (
    <GuardedPage page="estimates">
      <ScenarioCompare id={id} />
    </GuardedPage>
  );
}
