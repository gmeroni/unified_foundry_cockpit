'use client';

// The editor's client boundary. `ssr: false` for the reason app/providers.tsx
// gives for the cockpit: the store, the latch and the scenario all live in the
// browser, so a server render of the editors would render an empty plan.

import dynamic from 'next/dynamic';
import type { ReactNode } from 'react';
import { BootPending } from '@/components/Boot';

const ScenarioEditor = dynamic(() => import('./ScenarioEditor'), {
  ssr: false,
  loading: () => <BootPending />,
});

export function ScenarioEditorRoot(props: { id: string; canEdit: boolean; children: ReactNode }) {
  return <ScenarioEditor {...props} />;
}
