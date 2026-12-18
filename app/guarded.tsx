// The role check, as a component, so a page can be one line and still check.
//
// WHY THE PAGES CHECK AT ALL WHEN THE LAYOUT ALREADY DOES, and what is
// actually known about that.
//
// The reason to suspect the layout is not enough is Next's segment-level
// rendering: a client-side navigation between two siblings that share a layout
// fetches the payload for the PAGE segment, and whether the shared layout above
// it is re-executed is a framework scheduling detail. If it is not, then
// `app/(cockpit)/layout.tsx`'s check runs on the first document and on a hard
// reload, and four of every five navigations produce a payload -- rendered
// inside a provider tree carrying ~124 KB of client data -- that the check
// never saw.
//
// I COULD NOT CONFIRM THAT FROM THE DOCUMENTATION. Next 16's behaviour differs
// from training data, AGENTS.md points at `node_modules/next/dist/docs/` as the
// authority, and that path is unreadable in this working copy (a permission
// deny rule on `node_modules`). So the claim is NOT asserted here. What is
// asserted is the design response, which is correct either way:
//
//   * the layout checks, because it is what stops an unauthenticated document
//     causing a database read;
//   * every page checks, because a check that is only correct while a
//     framework scheduling detail holds is not a boundary;
//   * both read ONE request-scoped decision (server/auth/guard.ts's
//     `cockpitPageAccess`), so the pair costs one query per request, not six --
//     which is what makes "check everywhere" affordable rather than a slogan.
//
// e2e/authz.spec.ts revokes a session and then navigates CLIENT-SIDE, without a
// reload, and asserts the cockpit becomes unreachable. That test passes
// whichever way the framework behaves, and it fails if this component is
// removed from the pages -- which is the property worth pinning. It is also the
// same class of gap Phase 3's review found between `/api/state` and the pages,
// one level down.
//
// A COMPONENT RATHER THAN A `requirePageAccess()` CALL, because two of the four
// outcomes RENDER rather than redirect, and a function that throws cannot
// render. `pageOutcome` in server/auth/access.ts is the pure decision; this is
// the four-way switch on it, in one place, so six pages cannot each get it
// slightly wrong.

import { redirect } from 'next/navigation';
import { pageOutcome } from '../server/auth/access.ts';
import { cockpitPageAccess, openStore } from '../server/auth/guard.ts';
import { canReadCockpit, moduleLevelOf, modulePageOutcome } from '../server/auth/module-access.ts';
import { timelinesPageAccess } from '../server/auth/module-guard.ts';
import type { Access } from '../server/auth/access.ts';
import type { ModuleId, ModuleLevel } from '../db/modules.ts';
import type { Requirement } from '../db/roles.ts';
import { AccessRefused, AccessRefusedModule, AccessUnavailable } from './access-refused';

/**
 * Render `children` only if this request's access meets `required`.
 *
 * `access` IS INJECTABLE so the admin panel can pass its own (differently
 * labelled, differently cached) decision, and so a test can drive all four
 * branches without a request. It defaults to the cockpit's.
 *
 * `redirect()` THROWS, which is how Next implements it -- so nothing after it
 * runs and `children` is never evaluated for a refused request. That matters
 * more than it looks: `children` here is a `<Suspense>`-wrapped tree that would
 * otherwise read the store.
 */
export async function Guarded({
  required,
  children,
  access,
}: {
  required: Requirement;
  children: React.ReactNode;
  access?: Promise<Access>;
}): Promise<React.ReactNode> {
  const outcome = pageOutcome(await (access ?? cockpitPageAccess()), required);
  switch (outcome.kind) {
    case 'allow':
      return children;
    case 'redirect':
      redirect(outcome.to);
      // `redirect()` never returns; this is unreachable and exists because
      // TypeScript cannot see that through the function's declared type.
      return null;
    case 'forbidden':
      return <AccessRefused required={required} />;
    case 'unavailable':
      return <AccessUnavailable />;
  }
}

/**
 * The module variant: render `children` only if this request holds at least
 * `level` on `module`.
 *
 * THE SAME FOUR-WAY SWITCH, ON modulePageOutcome. It differs from `Guarded` in
 * the one place that matters: a `pending` user with a sufficient grant is
 * allowed, where pageOutcome would send them to /no-access. A person with no
 * grant still lands there if pending, or is refused in place otherwise.
 *
 * THE LEVEL IS READ HERE, AFTER THE ACCESS AND ONLY FOR A SIGNED-IN REQUEST
 * (moduleLevelOf opens the store for nothing else), so an anonymous request
 * costs no grant query. `access` is injectable for the same two reasons as
 * `Guarded`'s; it defaults to the Timelines page decision.
 */
export async function GuardedModule({
  module,
  level,
  children,
  access,
}: {
  module: ModuleId;
  level: Exclude<ModuleLevel, 'none'>;
  children: React.ReactNode;
  access?: Promise<Access>;
}): Promise<React.ReactNode> {
  const resolved = await (access ?? timelinesPageAccess());
  const held = await moduleLevelOf(resolved, module, openStore);
  const outcome = modulePageOutcome(resolved, held, level);
  switch (outcome.kind) {
    case 'allow':
      return children;
    case 'redirect':
      redirect(outcome.to);
      return null;
    case 'forbidden':
      return <AccessRefusedModule module={module} canReadCockpit={canReadCockpit(resolved)} />;
    case 'unavailable':
      return <AccessUnavailable />;
  }
}
