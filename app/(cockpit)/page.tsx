import type { Metadata } from 'next';
// Cockpit — supply/demand KPI tiles, the skill x month gap heatmap, the biggest
// deficits.
//
// This shape is all six route segments: a view wrapped in one role check, and
// nothing else.
//
// WHY THE CHECK IS HERE AND NOT ONLY IN app/(cockpit)/layout.tsx. Whether Next
// re-executes a shared layout for a client-side navigation between two of its
// own children is a framework scheduling detail, and a check that is only
// correct while that detail holds is not a boundary -- especially for a payload
// rendered inside a provider tree carrying ~124 KB of client data.
// app/guarded.tsx has the argument in full, including what could and could not
// be verified about that detail. The cost here is one component and no extra
// query, because both checks read the same request-scoped decision.
//
// The view is unchanged and carries 'use client' itself, so a page still adds
// no behaviour of its own.
import { Guarded } from '../guarded';
import Cockpit from '@/views/Cockpit';

export const metadata: Metadata = { title: 'Cockpit' };

export default function Page(): React.ReactNode {
  return (
    <Guarded required="viewer">
      <Cockpit />
    </Guarded>
  );
}
