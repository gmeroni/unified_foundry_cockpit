// The page-grant check, as components, so a page can be one line and still check.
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
// from training data and AGENTS.md points at `node_modules/next/dist/docs/` as
// the authority; that path was unreadable when this was written (a permission
// deny rule on `node_modules`). So the claim is NOT asserted here. What is
// asserted is the design response, which is correct either way:
//
//   * the layout checks, because it is what stops an unauthenticated document
//     causing a database read;
//   * every page checks, because a check that is only correct while a
//     framework scheduling detail holds is not a boundary;
//   * both read ONE request-scoped decision, so the pair costs one query per
//     request, not six -- which is what makes "check everywhere" affordable
//     rather than a slogan.
//
// e2e/authz.spec.ts revokes a session and then navigates CLIENT-SIDE, without a
// reload, and asserts the cockpit becomes unreachable. That test passes
// whichever way the framework behaves, and it fails if these components are
// removed from the pages -- which is the property worth pinning.
//
// COMPONENTS RATHER THAN A `requirePageAccess()` CALL, because some outcomes
// RENDER rather than redirect, and a function that throws cannot render.
//
// The layout and the pages keep one shape:
// the layout asks whether the surface may render at all, each page asks about
// its own page, and both read the same `cache()`d access and grants, so the pair
// costs one grant query per request.
//
// TWO QUESTIONS, TWO COMPONENTS.
//   * `GuardedSurface` is the layout's: may this request render the surface at
//     all? For the cockpit that is "may it receive the snapshot", because the
//     layout renders the whole snapshot into the document. A person who can
//     open other pages is SENT to the first of them rather than refused -- the
//     layout cannot know which URL was asked for, and `/` after sign-in is
//     where a Project Planning-only person would otherwise hit a wall.
//   * `GuardedPage` is the page's: may this person open THIS page at this level?
//     Refused in place, naming the page and linking the ones they can open.
//
// THE DECISION IS server/auth/page-access.ts's `pageAccessOutcome`; this file is
// only the four-way switch on it.

import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  openablePages,
  PAGE_LABEL,
  type PageGrants,
  type PageId,
  type PageLevel,
} from '../db/pageAccess.ts';
import { pageOutcome, type Access } from '../server/auth/access.ts';
import { NO_ACCESS_PATH } from '../server/auth/auth0.ts';
import { cockpitPageAccess } from '../server/auth/guard.ts';
import { timelinesPageAccess } from '../server/auth/module-guard.ts';
import { pageAccessOutcome } from '../server/auth/page-access.ts';
import { cockpitPageGrants, timelinesPageGrants } from '../server/auth/page-guard.ts';
import { firstOpenableHref, PAGE_HREF } from '@/components/topnav/workspaces';
import { AccessUnavailable } from './access-refused';
import { adminDecision } from './admin/admin-decision';
import { StatePage } from './state-page';

/** Which surface's cached decision to read. */
export type Surface = 'cockpit' | 'timelines';

interface Decision {
  readonly access: Access;
  readonly grants: PageGrants | null;
}

/**
 * The access and grants for this render. `grants` is `null` when the grant read
 * failed: the access was read a moment ago, so that is the store going away
 * mid-request, and the answer is "unavailable", not a crashed page.
 */
async function decide(surface: Surface): Promise<Decision> {
  const access = await (surface === 'cockpit' ? cockpitPageAccess() : timelinesPageAccess());
  try {
    const grants = await (surface === 'cockpit' ? cockpitPageGrants() : timelinesPageGrants());
    return { access, grants };
  } catch (error) {
    console.error(`[access] ${surface} page grant read failed:`, error);
    return { access, grants: null };
  }
}

/** The refusal a signed-in person sees on a page they cannot open. */
export function PageRefused({
  page,
  need,
  grants,
  landmark = true,
}: {
  page: PageId;
  need: Exclude<PageLevel, 'none'>;
  grants: PageGrants;
  landmark?: boolean;
}) {
  const others = openablePages(grants).filter((p) => p !== page);
  return (
    <StatePage landmark={landmark}>
      <section className="card state-panel">
        <p className="eyebrow state-panel__kind">Not granted</p>
        <h1 className="state-panel__h">
          {need === 'edit'
            ? `${PAGE_LABEL[page]} needs edit access`
            : `${PAGE_LABEL[page]} isn't granted to you`}
        </h1>
        <p className="state-panel__p">
          Your account is signed in and in good standing. An administrator decides which pages each
          person can open; ask one if you need {PAGE_LABEL[page]}.
        </p>
        {others.length > 0 ? (
          <div className="state-panel__cta">
            {others.slice(0, 3).map((p, i) => (
              <Link
                key={p}
                className={`ui-btn ui-btn--sm${i === 0 ? ' ui-btn--primary' : ''}`}
                href={PAGE_HREF[p]}
              >
                {PAGE_LABEL[p]}
              </Link>
            ))}
          </div>
        ) : null}
      </section>
    </StatePage>
  );
}

/**
 * Render `children` only if this request may open `page` at `need`.
 *
 * `landing` IS FOR `/`: the page sign-in returns to. A person who cannot open
 * it but can open others is sent to the first of those instead of refused.
 *
 * `redirect()` THROWS, which is how Next implements it, so nothing after it
 * runs and `children` is never evaluated for a refused request.
 */
export async function GuardedPage({
  page,
  need = 'view',
  surface = 'cockpit',
  landing = false,
  landmark = true,
  children,
}: {
  page: PageId;
  need?: Exclude<PageLevel, 'none'>;
  surface?: Surface;
  landing?: boolean;
  landmark?: boolean;
  children: React.ReactNode;
}): Promise<React.ReactNode> {
  const { access, grants } = await decide(surface);
  if (grants === null) return <AccessUnavailable landmark={landmark} />;
  const outcome = pageAccessOutcome(access, grants, page, need);
  switch (outcome.kind) {
    case 'allow':
      return children;
    case 'redirect':
      redirect(outcome.to);
      return null;
    case 'forbidden': {
      const elsewhere = landing ? firstOpenableHref(grants) : null;
      if (elsewhere !== null) redirect(elsewhere);
      return <PageRefused page={page} need={need} grants={grants} landmark={landmark} />;
    }
    case 'unavailable':
      return <AccessUnavailable landmark={landmark} />;
  }
}

/**
 * Render `children` only if `allows(grants)`: the layout's check.
 *
 * Not signed in: ./access.ts's `pageOutcome` decides where a stranger goes, as
 * everywhere. Signed in without it: the first page they can open, or
 * /no-access when there is none.
 */
export async function GuardedSurface({
  surface,
  allows,
  refuseAs,
  children,
}: {
  surface: Surface;
  allows: (grants: PageGrants) => boolean;
  /**
   * The page to name in an in-place refusal, for a surface that IS one page.
   * Without it a person who can open other pages is sent to the first of them,
   * which the cockpit needs (`/` after sign-in, for a Planning-only person).
   * With it they are told, where they stand, that this page is not granted,
   * with links to the ones that are: someone who typed /timelines learns why
   * rather than landing on Team without a word.
   */
  refuseAs?: PageId;
  children: React.ReactNode;
}): Promise<React.ReactNode> {
  const { access, grants } = await decide(surface);
  if (access.status !== 'signed-in') {
    const outcome = pageOutcome(access, 'admin');
    if (outcome.kind === 'redirect') redirect(outcome.to);
    return <AccessUnavailable />;
  }
  if (grants === null) return <AccessUnavailable />;
  if (allows(grants)) return children;
  const elsewhere = firstOpenableHref(grants);
  if (elsewhere !== null && refuseAs !== undefined)
    return <PageRefused page={refuseAs} need="view" grants={grants} />;
  redirect(elsewhere ?? NO_ACCESS_PATH);
  return null;
}

/** The admin panel's guard, for app/admin/layout.tsx: ./admin/admin-decision.tsx decides. */
export async function GuardedAdmin({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactNode> {
  const decision = await adminDecision();
  return decision.kind === 'allow' ? children : decision.ui;
}
