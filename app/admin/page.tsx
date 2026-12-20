// Who may use this deployment, and the four things an administrator can do
// about it.
//
// EVERYTHING ON THIS PAGE IS SERVER-RENDERED EXCEPT THE BUTTONS. The rows come
// out of `app_user` in this request; only ./user-actions.tsx is a client
// component, and it holds no copy of the data -- it holds a URL, a busy flag
// and whatever the server last refused with. So there is no store to get out
// of step with the table, no optimistic list to reconcile, and no second
// opinion about who is an admin.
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
// The layout's `Guarded` really is sufficient today -- `children` reaches it
// unrendered, so a refused request never calls this function and never reaches
// `listAppUsers`. "Today" is doing the work in that sentence: it holds because
// `/admin` currently has no sibling segments, which is a fact about the router
// rather than about this boundary, and it is the same class of assumption the
// six cockpit pages stopped relying on (app/guarded.tsx has that argument).
//
// So the check is repeated here, ABOVE the store read, and the ordering below
// is the whole of it: `adminPageAccess()` is awaited and refused before
// `listAppUsers` is called, so a second check cannot leak the query it exists
// to prevent. It costs nothing -- `adminPageAccess` is `cache()`d, so this and
// the layout's are one `SELECT`.
//
// NO EMPTY STATE, and it is not an omission. Reaching this page means passing
// `Guarded required="admin"`, which means `ensureAppUser` upserted the
// reader's own row during the very check that let them in. `users` therefore
// always has at least one element -- the reader -- and UI for a case that
// cannot arise is UI nobody will ever see fail.

import { redirect } from 'next/navigation';
import { accessUser, pageOutcome } from '../../server/auth/access.ts';
import { adminPageAccess, adminStore } from '../../server/auth/guard.ts';
import { AccessRefused, AccessUnavailable } from '../access-refused';
import { isRevoked, listAppUsers, ROLES, type Role } from '../../db/roles.ts';
import { listModuleGrants, MODULE_LEVELS, type ModuleLevel } from '../../db/modules.ts';
import { UserActions } from './user-actions';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Administration' };

// THE SIX INLINE OBJECTS ARE app/states.css's `.state-admin*` NOW, and one of
// them was a carried defect rather than a style.
//
// `/admin` WAS THE APP'S FOURTH PAGE WIDTH. PROGRESS.md recorded it: an inline
// `maxWidth: '72rem'`, invented here because the route sits outside the
// `(cockpit)` group and so never received `.shell__content`. It is still
// outside the group -- it must be, it reads no store and must not cause one to
// be read -- but it no longer invents a measure. `.state-admin` takes
// `--page-max` and the same `--page-gutter` and the same 2560 step the shell
// uses, so a change to the page measure now reaches this page too instead of
// leaving it behind at a number nobody remembers choosing.
//
// It also got WIDER, from 1152 to 1480, and that is the fix rather than a side
// effect: this table has six columns, one of which is a 40-character opaque
// identifier, and `72rem` is most of why the horizontal scroller below was
// needed on an ordinary laptop in the first place.

/**
 * What each role actually grants, in the reader's words rather than the
 * ranking's.
 *
 * THE COLUMN EARNS ITS PLACE THIS WAY. The select in the actions cell already
 * shows the role, so a column that repeated the same four words would be
 * furniture. What it is not obvious from the word alone is that `pending` is
 * not a weak role but the absence of one, and that is the single fact an
 * administrator reading this table most needs -- it is why the person who
 * emailed them cannot see anything.
 */
const GRANTS: Record<Role, string> = {
  pending: 'Nothing at all, yet',
  viewer: 'Reads every view',
  editor: 'Reads and edits',
  admin: 'Reads, edits, and this page',
};

/**
 * What the Project Planning level means, in the reader's words. The role decides
 * Financials and Delivery Monitor; this decides Project Planning; an admin holds
 * write on both.
 */
const TIMELINES_GRANTS: Record<ModuleLevel, string> = {
  none: 'No Project Planning access',
  read: 'Views boards',
  write: 'Views and edits boards, people and budget groups',
};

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
  // ONE DECISION, ASKED FOR TWICE. `adminPageAccess` is wrapped in React's
  // request-scoped `cache()`, so this call and ./layout.tsx's are the same
  // `SELECT` -- the panel learns who "you" are for free rather than by a
  // second query or by threading the layout's answer down through props Next
  // does not provide.
  //
  // AND IT IS ACTED ON HERE, not merely read. See the header: the layout's
  // guard is sufficient only while `/admin` has no siblings, and every
  // statement below this block is either the refusal or the query.
  const access = await adminPageAccess();
  const outcome = pageOutcome(access, 'admin');
  if (outcome.kind === 'redirect') redirect(outcome.to);
  if (outcome.kind === 'forbidden') return <AccessRefused required="admin" />;
  if (outcome.kind === 'unavailable') return <AccessUnavailable />;

  const you = accessUser(access);
  const store = await adminStore();
  const users = await listAppUsers(store);
  const grants = await listModuleGrants(store, 'timelines');

  return (
    <div className="state-admin">
      <p className="eyebrow">Administration</p>
      <h1 className="state-admin__h">Who may open what</h1>
      <p className="state-admin__lede">
        Anybody can register a passkey; nobody gets anything by doing it. A new sign-in lands here
        as <strong>pending</strong> and stays there until somebody on this page says otherwise.
      </p>
      <p className="state-admin__lede">
        Two decisions, made separately. The <strong>role</strong> decides the Financials workspace
        (Team, Project Estimates, Roadmap, Contract &amp; WOs and their settings) and Delivery
        Monitor in Planning. The <strong>Project Planning level</strong> decides the boards: none,
        read or write. An admin has write access everywhere, so an admin&rsquo;s Project Planning
        level is not set here.
      </p>

      <section className="card state-admin__card">
        <div className="state-admin__scroll">
          <table className="state-admin__t">
            <caption className="eyebrow">
              {users.length === 1 ? '1 identity' : `${users.length} identities`}, oldest first
            </caption>
            <thead>
              <tr>
                <th scope="col" className="eyebrow">
                  Identity
                </th>
                <th scope="col" className="eyebrow">
                  Role
                </th>
                <th scope="col" className="eyebrow">
                  Project Planning
                </th>
                <th scope="col" className="eyebrow">
                  Registered
                </th>
                <th scope="col" className="eyebrow">
                  Last seen
                </th>
                <th scope="col" className="eyebrow">
                  Status
                </th>
                <th scope="col" className="eyebrow state-admin__right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const revoked = isRevoked(user);
                const timelines: ModuleLevel =
                  user.role === 'admin' ? 'write' : (grants.get(user.sub) ?? 'none');
                const isSelf = you !== null && you.sub === user.sub;
                // THE `sub` IS THE LABEL. THE EMAIL IS EVIDENCE, AND WEAK
                // EVIDENCE.
                //
                // This was the other way round -- email first, `sub` in small
                // grey type underneath, with a comment saying "an address is
                // what an administrator recognises". A security review of this
                // phase called that the sharpest edge in the whole design, and
                // it was right.
                //
                // Registration is OPEN. The `email` claim comes from a
                // self-registered identity, `email_verified` is neither
                // requested nor stored, and `ensureAppUser` REFRESHES the
                // address on every request -- so it can also be changed after
                // promotion. An attacker registers a passkey carrying a real
                // colleague's address, the admin sees a name they recognise in
                // the position reserved for identity, and promotes them. The
                // whole design reduces to one human decision, and that was the
                // decision being fed an attacker-chosen string.
                //
                // Authorisation itself was never affected -- it keys on `sub`
                // throughout -- which is exactly why this is a UI change and
                // not a schema one.
                //
                // The residual, stated: an admin can still be fooled by a
                // `sub` they were given out of band. That is why `/no-access`
                // shows a visitor their OWN `sub` to hand over, and why the
                // address is still shown at all -- as a hint, marked, rather
                // than as a name.
                const identity = user.sub;
                return (
                  <tr key={user.sub}>
                    <th scope="row">
                      <code className="state-admin__sub">{user.sub}</code>
                      {user.email === null ? null : (
                        <div className="state-admin__hint">
                          self-asserted, unverified: {user.email}
                        </div>
                      )}
                      {isSelf ? <div className="eyebrow state-admin__hint">This is you</div> : null}
                    </th>
                    <td>
                      <div className="state-admin__role">{user.role}</div>
                      <div className="state-admin__grant">{GRANTS[user.role]}</div>
                    </td>
                    <td>
                      <div className="state-admin__role">{timelines}</div>
                      <div className="state-admin__grant">
                        {user.role === 'admin'
                          ? 'Admin: write everywhere'
                          : TIMELINES_GRANTS[timelines]}
                      </div>
                    </td>
                    <td>
                      <Timestamp iso={user.createdAt} />
                    </td>
                    <td>
                      <Timestamp iso={user.lastSeenAt} />
                    </td>
                    <td>
                      <span
                        className={`state-admin__status state-admin__status--${revoked ? 'revoked' : 'active'}`}
                      >
                        {revoked ? 'Revoked' : 'Active'}
                      </span>
                    </td>
                    <td className="state-admin__right">
                      <UserActions
                        sub={user.sub}
                        identity={identity}
                        role={user.role}
                        revoked={revoked}
                        isSelf={isSelf}
                        roles={ROLES}
                        timelines={timelines}
                        moduleLevels={MODULE_LEVELS}
                      />
                    </td>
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
        Management API, which this deployment cannot currently reach at all
        (server/auth/management.ts's header measures it), so the button answers
        503 and changes nothing rather than removing the row and letting the
        account come straight back as a new pending sign-up.
      */}
      <p className="state-admin__note">
        <strong>Revoke</strong> shuts an account out on its very next request and survives a
        re-login, and you can undo it. <strong>Delete</strong> also removes the identity from Auth0,
        so it needs that connection to be working — if it is not, nothing is deleted and the button
        says so.
      </p>
    </div>
  );
}
