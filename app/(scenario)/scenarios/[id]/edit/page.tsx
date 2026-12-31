import type { Metadata } from 'next';
// Quotations, editing a scenario's plan. The layout above loaded the scenario
// into the store; this is the live page's component, unchanged.
import Demand from '@/features/demand';

export const metadata: Metadata = { title: 'Scenario · Quotations' };

export default function Page(): React.ReactNode {
  return <Demand />;
}
