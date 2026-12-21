// The admin panel's access decision, as a function the page can act on above
// its store read.
//
// ITS OWN MODULE, NOT app/guarded-page.tsx, because that file exports
// components and Fast Refresh needs a component module to export nothing else.
// `GuardedAdmin` there wraps this for app/admin/layout.tsx; app/admin/page.tsx
// calls it directly, because it must refuse BEFORE `listAppUsers` runs rather
// than wrap a tree that already ran it (the page's header says why it checks
// for itself).
//
// server/auth/page-access.ts's `adminAccessOutcome` decides, from the grants
// rather than the role column: every person granted pages one by one still has
// role `pending`, and `pageOutcome(access, 'admin')` would send them all to the
// waiting page.

import { redirect } from 'next/navigation';
import { adminPageAccess } from '../../server/auth/guard.ts';
import { adminAccessOutcome } from '../../server/auth/page-access.ts';
import { adminPageGrants } from '../../server/auth/page-guard.ts';
import { AccessRefused, AccessUnavailable } from '../access-refused';

export type AdminDecision =
  | { readonly kind: 'allow'; readonly sub: string }
  | { readonly kind: 'refused'; readonly ui: React.ReactNode };

/**
 * Allowed (with the admin's `sub`), refused with the UI to show, or a redirect
 * (`redirect()` throws). A grant read that fails is "unavailable": the access
 * was read a moment ago, so that is the store going away mid-request.
 */
export async function adminDecision(): Promise<AdminDecision> {
  const access = await adminPageAccess();
  let grants;
  try {
    grants = await adminPageGrants();
  } catch (error) {
    console.error('[access] admin page grant read failed:', error);
    return { kind: 'refused', ui: <AccessUnavailable /> };
  }
  const outcome = adminAccessOutcome(access, grants);
  switch (outcome.kind) {
    case 'allow':
      return { kind: 'allow', sub: outcome.user.sub };
    case 'redirect':
      redirect(outcome.to);
      return { kind: 'refused', ui: null };
    case 'forbidden':
      return { kind: 'refused', ui: <AccessRefused required="admin" /> };
    case 'unavailable':
      return { kind: 'refused', ui: <AccessUnavailable /> };
  }
}
