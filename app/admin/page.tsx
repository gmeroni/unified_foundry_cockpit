// Who may open which page of this deployment, and what an administrator can do
// about each person: a level per page, admin, revoke, delete.
//
// ONE COLUMN PER PAGE OF THE BAR, grouped by workspace, because the panel this
// replaced had a role select and a module select per row and no way to tell
// from either which pages it decided. The key and the disclosure above the
// grid say what each level does and what a grant sends to the browser.
//
// EVERYTHING ON THIS PAGE IS SERVER-RENDERED EXCEPT THE ROW CONTROLS. The rows
// come out of `app_user` and `user_page_access` in this request; only
// ./user-actions.tsx is a client component, and it holds no copy of the data
// beyond the levels a reader has chosen and not yet saved. Every save ends in
// `router.refresh()`, so there is no optimistic list to reconcile and no second
// opinion about who holds what.
//
// IT IS NOT A COCKPIT PAGE, and the absence of chrome is the visible half of
// that. `/admin` is outside the `(cockpit)` route group, so app/boot-gate.tsx
// never runs, `readBootSnapshot` is never called, and none of the client
// dataset -- 23 projects with euro contract values, 15 named people -- is in
// this document. An administrator does not need it to change a role, and a
// page that shipped it would put the whole dataset behind a second, newer,
// less-examined guard for no gain at all.
//
// IT CHECKS FOR ITSELF AS WELL AS THROUGH ./layout.tsx, AND THE ORDER MATTERS.
// The layout's `GuardedAdmin` really is sufficient today -- `children` reaches it
// unrendered, so a refused request never calls this function and never reaches
// `listAppUsers`. "Today" is doing the work in that sentence: it holds because
// `/admin` currently has no sibling segments, which is a fact about the router
// rather than about this boundary, and it is the same class of assumption the
// six cockpit pages stopped relying on (app/guarded.tsx has that argument).
//
// So the check is repeated here, ABOVE the store read, and the ordering below
// is the whole of it: `adminDecision()` is awaited and refused before
// `listAppUsers` is called, so a second check cannot leak the query it exists
// to prevent. It costs nothing -- the access and grants are `cache()`d, so
// this and the layout's share one read of each.
//
// NO EMPTY STATE, and it is not an omission. Reaching this page means passing
// `GuardedAdmin`, which means `ensureAppUser` upserted the reader's own row
// during the very check that let them in. `users` therefore
// always has at least one element -- the reader -- and UI for a case that
// cannot arise is UI nobody will ever see fail.

import { adminStore } from '../../server/auth/guard.ts';
import { withPages, type AdminListedUser } from '../../server/auth/admin-api.ts';
import { adminDecision } from './admin-decision';
import { isRevoked, listAppUsers } from '../../db/roles.ts';
import { listPageGrants } from '../../db/pageAccess.ts';
import {
  FINANCIALS_PAGES,
  hasAnyGrant,
  PAGE_LABEL,
  PLANNING_PAGES,
  type PageId,
} from '@/domain/pages';
import { UserActions } from './user-actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Administration' };

// THE INLINE OBJECTS THAT WERE HERE ARE app/states.css's `.state-admin*`, and
// the panel takes the shell's page measure rather than inventing one.

/**
 * The column headings under each workspace. The workspace row above says which
 * Settings is which, so the cell says only "Settings".
 */
const COLUMN_LABEL: Readonly<Record<PageId, string>> = {
  ...PAGE_LABEL,
  financials_settings: 'Settings',
  planning_settings: 'Settings',
};

/**
 * Waiting for access: signed in, not revoked, not an admin, and no page at
 * view or above. THESE ROWS COME FIRST, because each is a person who emailed
 * somebody to say they cannot see anything, and the decision about them is the
 * reason most visits to this page happen.
 */
function isWaiting(user: AdminListedUser): boolean {
  return !user.admin && !isRevoked(user) && !hasAnyGrant(user.pages);
}

/**
 * An ISO 8601 string as something a person can read, in UTC, deterministically.
 *
 * NOT `toLocaleString`. This renders on a server whose timezone is not the
 * reader's and whose locale is not either, so a localised string here would be
 * a confident lie about when something happened -- and the two columns it
 * formats are the ones an administrator uses to decide whether an account is
 * dormant. UTC, said out loud, is the one answer that is the same for
 * everybody looking at it.
 *
 * IT FALLS BACK TO THE RAW VALUE. The column is `text` (db/schema.sql says
 * why), so nothing at the database level stops a row holding something this
 * pattern does not match. Showing it verbatim is more honest than showing
 * "Invalid Date".
 */
function readableUtc(iso: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  return match === null ? iso : `${match[1]} ${match[2]} UTC`;
}

function Timestamp({ iso }: { iso: string | null }) {
  // An em-dash rather than "never": the column is "last seen", and "never" is
  // a claim about the account's whole history that a NULL does not make -- the
  // column was added by a migration, so an older row can be null and still
  // belong to somebody who signs in daily.
  if (iso === null) return <span className="state-admin__dash">&mdash;</span>;
  return (
    <time dateTime={iso} className="num state-admin__when">
      {readableUtc(iso)}
    </time>
  );
}

export default async function AdminPage() {
  // ONE DECISION, ASKED FOR TWICE. `adminDecision` reads the request-scoped
  // `cache()`d access and grants, so this call and ./layout.tsx's are the same
  // queries. AND IT IS ACTED ON HERE, above the store read: the layout's guard
  // is sufficient only while `/admin` has no siblings (see the header).
  const decision = await adminDecision();
  if (decision.kind === 'refused') return decision.ui;
  const you = decision.sub;
  const store = await adminStore();
  const listed = withPages(await listAppUsers(store), await listPageGrants(store));
  // Waiting rows first, each group keeping the store's oldest-first order.
  const users = [...listed.filter(isWaiting), ...listed.filter((user) => !isWaiting(user))];
  const waiting = listed.filter(isWaiting).length;

  return (
    <div className="state-admin">
      <p className="eyebrow">Administration</p>
      <h1 className="state-admin__h">Who may open what</h1>
      <p className="state-admin__lede">
        Anybody can register a passkey; nobody gets anything by doing it. A new sign-in lands here{' '}
        <strong>waiting for access</strong> and stays there until somebody grants it a page. Each
        column below is one page of the bar, and each cell is what this person may do there.
      </p>

      {/* THE KEY, beside the grid rather than in a tooltip: the admin asked for
          it because a row of unlabelled dropdowns did not say what each one
          decided. */}
      <dl className="state-admin__key">
        <div>
          <dt>None</dt>
          <dd>The page is not in their bar and refuses to open.</dd>
        </div>
        <div>
          <dt>View</dt>
          <dd>They can open it. Nothing they change there is saved.</dd>
        </div>
        <div>
          <dt>Edit</dt>
          <dd>
            They can open it and save. Roadmap has nothing to edit; Planning settings has nothing to
            only view.
          </dd>
        </div>
        <div>
          <dt>Admin</dt>
          <dd>Edit on every page, and this one. An admin&rsquo;s row is not set page by page.</dd>
        </div>
      </dl>

      {/*
        THE DISCLOSURE THE PAGE GRANTS NEED, said where the grant is made. The
        Financials figures are one document (src/domain/pages.ts,
        `readsSnapshot`): a page grant decides what is shown and what may be
        saved, not what reaches the browser. Hiding a column is not a control
        over the numbers in it, and an admin deciding who may see client rates
        has to know that before choosing View. Delivery Monitor is NOT in that
        document since A3: it reads its own feed (src/domain/monitor.ts), and the
        second paragraph says what that feed holds, so a Monitor grant is a
        decision about effort, not about money. The third is the one place
        addresses reach a browser: Planning settings Edit reads and writes work
        emails (db/migrations/0013_person_email.sql), Project Planning never does.
      */}
      <aside className="state-admin__disclose" aria-label="What a grant sends to the browser">
        <p>
          <strong>View on any Financials page sends every Financials figure to that browser</strong>{' '}
          &mdash; rates, contract values and estimates included, whichever page was granted. The
          grant decides what they see and what they may save, not what they receive.
        </p>
        <p>
          <strong>Delivery Monitor sends none of them.</strong> It receives each project&rsquo;s
          quoted effort in man-days, its WO codes and the imported DevOps and plan extracts &mdash;
          no rate, contract value or Team member. Project Planning and Planning settings on their
          own send none of them either; a board&rsquo;s contract strip appears only for someone who
          also holds a Financials page.
        </p>
        <p>
          <strong>Planning settings Edit also sends people&rsquo;s work emails</strong>, which fill
          Assigned To in the Azure DevOps export, and lets them change those addresses. Project
          Planning on its own never receives an address.
        </p>
      </aside>

      <section className="card state-admin__card">
        <div className="state-admin__scroll">
          <table className="state-admin__t state-admin__t--grid">
            <caption className="eyebrow">
              {users.length === 1 ? '1 identity' : `${users.length} identities`}
              {waiting > 0 ? `, ${waiting} waiting for access (listed first)` : ''}
            </caption>
            <thead>
              <tr>
                <th scope="col" rowSpan={2} className="eyebrow">
                  Identity
                </th>
                <th
                  scope="colgroup"
                  colSpan={FINANCIALS_PAGES.length}
                  className="eyebrow state-admin__ws"
                >
                  Financials
                </th>
                <th
                  scope="colgroup"
                  colSpan={PLANNING_PAGES.length}
                  className="eyebrow state-admin__ws"
                >
                  Planning
                </th>
                <th scope="col" rowSpan={2} className="eyebrow state-admin__right">
                  Actions
                </th>
              </tr>
              <tr>
                {[...FINANCIALS_PAGES, ...PLANNING_PAGES].map((page) => (
                  <th
                    key={page}
                    scope="col"
                    className={`eyebrow state-admin__page${page === 'delivery_monitor' ? ' state-admin__page--first' : ''}`}
                  >
                    {COLUMN_LABEL[page]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const revoked = isRevoked(user);
                const isSelf = you === user.sub;
                // THE `sub` IS THE LABEL. THE EMAIL IS EVIDENCE, AND WEAK
                // EVIDENCE. Registration is open, `email_verified` is neither
                // requested nor stored, and `ensureAppUser` refreshes the
                // address on every request, so an attacker can register a
                // passkey carrying a colleague's address. Authorisation keys on
                // `sub` throughout; the address is shown as a marked hint, and
                // `/no-access` shows a visitor their own `sub` to hand over.
                const identity = user.sub;
                return (
                  <tr
                    key={user.sub}
                    className={isWaiting(user) ? 'state-admin__waiting' : undefined}
                  >
                    <th scope="row">
                      <code className="state-admin__sub">{user.sub}</code>
                      {user.email === null ? null : (
                        <div className="state-admin__hint">
                          self-asserted, unverified: {user.email}
                        </div>
                      )}
                      <div className="state-admin__tags">
                        {isSelf ? <span className="state-admin__tag">This is you</span> : null}
                        {user.admin ? <span className="state-admin__tag">Admin</span> : null}
                        {isWaiting(user) ? (
                          <span className="state-admin__tag state-admin__tag--waiting">
                            Waiting for access
                          </span>
                        ) : null}
                        {revoked ? (
                          <span className="state-admin__tag state-admin__status--revoked">
                            Revoked
                          </span>
                        ) : null}
                      </div>
                      <div className="state-admin__hint">
                        Registered <Timestamp iso={user.createdAt} />
                        {' · '}last seen <Timestamp iso={user.lastSeenAt} />
                      </div>
                    </th>
                    <UserActions
                      sub={user.sub}
                      identity={identity}
                      admin={user.admin}
                      revoked={revoked}
                      isSelf={isSelf}
                      pages={user.pages}
                    />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/*
        REVOKE AND DELETE ARE NOT THE SAME OPERATION, and the difference is the
        one thing on this page an administrator can get expensively wrong.
        Revoke is local, immediate and reversible; delete needs the Auth0
        Management API (server/auth/management.ts), so when that is unreachable
        the button answers 503 and changes nothing rather than removing the row
        and letting the account come straight back as a new sign-up.
      */}
      <p className="state-admin__note">
        <strong>Revoke</strong> shuts an account out on its very next request, whatever its grants,
        and survives a re-login; you can undo it. <strong>Delete</strong> also removes the identity
        from Auth0, so it needs that connection to be working &mdash; if it is not, nothing is
        deleted and the button says so.
      </p>
    </div>
  );
}
