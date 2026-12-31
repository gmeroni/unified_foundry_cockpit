import type { Metadata } from 'next';
// Every segment carries its own `<GuardedPage>`; app/guarded-page.tsx has why.
// Scenarios have no page key of their own: they are Quotations' (View to see
// them, Edit to create, edit and apply), docs/design/2026-12-scenarios.md.
import { GuardedPage } from '../../guarded-page';
import { ScenarioList } from '@/features/scenarios';

export const metadata: Metadata = { title: 'Scenarios' };

export default function Page(): React.ReactNode {
  return (
    <GuardedPage page="estimates">
      <ScenarioList />
    </GuardedPage>
  );
}
