// The admin panel's boundary: `admin` or nothing, decided before the page
// function is ever called.
//
// WHY THE CHECK IS HERE AND NOT IN page.tsx. `children` is an UNRENDERED
// element when it reaches `Guarded`, and `Guarded` returns it only on `allow`
// -- so a refused request never invokes app/admin/page.tsx, which means it
// never reaches `listAppUsers` and never opens the store. A check inside the
// page would run AFTER its own `await`s had already read every row in
// `app_user`; it would refuse correctly and leak the query anyway. This is the
// same argument app/(cockpit)/layout.tsx makes for putting `Guarded` outside
// its `<Suspense>`.
//
// AND WHY THAT IS ENOUGH HERE, WHERE IT IS NOT ENOUGH FOR THE COCKPIT.
// app/guarded.tsx's header explains that a layout does not re-render on a
// client-side navigation BETWEEN SIBLINGS that share it, which is why each of
// the six cockpit pages carries its own check. `/admin` has no siblings: one
// segment, one page, and every arrival at it is either a fresh document or a
// navigation into this layout, both of which run the line below. THE DAY A
// SECOND ROUTE APPEARS UNDER `app/admin/` -- `/admin/audit`, say -- that stops
// being true, and that page needs its own `<Guarded required="admin">` before
// it reads anything. There is no mechanism enforcing this; it is a comment,
// which is why it is written in the file a person adding that route will open.
//
// `adminPageAccess()` RATHER THAN THE DEFAULT, and the difference is one word
// in a log line. server/auth/guard.ts wires two request-scoped decisions over
// the same function so that a misconfigured deployment's log says which surface
// was being refused. Passing it explicitly is also what `Guarded`'s injectable
// `access` prop is for.
//
// `force-dynamic` because the answer is per-session and per-request: the role
// is re-read on every request, which is what makes a revocation bite on the
// next click, and a cached document would be one admin's panel served to
// somebody else.

import { Guarded } from '../guarded';
import { adminPageAccess } from '../../server/auth/guard.ts';
import { AdminFrame } from './admin-frame';

export const dynamic = 'force-dynamic';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Guarded required="admin" access={adminPageAccess()}>
      <AdminFrame>{children}</AdminFrame>
    </Guarded>
  );
}
