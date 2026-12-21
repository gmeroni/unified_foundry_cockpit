'use client';

// The three things an administrator can do to one row, and the one thing they
// cannot do to their own.
//
// THE ONLY CLIENT COMPONENT IN THE PANEL. app/admin/page.tsx is a Server
// Component that reads `app_user` and renders a table; this is the interactive
// cell at the end of each row. Everything else about the panel -- who the rows
// are, what their roles are, who "you" are -- is decided on the server and
// arrives as text, so a reader with the devtools open can change nothing by
// editing state. What they can do is call the endpoint directly, which is why
// server/auth/admin-api.ts re-checks everything below and why nothing here is
// load-bearing for authorisation.
//
// -------------------------------------------------------------------------
// NOTHING UNDER db/ IS IMPORTED FOR ITS VALUE, ONLY FOR ITS TYPE
// -------------------------------------------------------------------------
//
// `Role` comes in as `import type`, which the compiler erases, and the four
// role NAMES arrive as a prop rather than as an import of `ROLES`. That looks
// like ceremony and is not: a value imported here lands in a chunk under
// `/_next/static/`, which server/auth/gate.ts's `PUBLIC_PREFIXES` serves to
// anybody at all, and db/roles.ts is a module whose other exports are the SQL
// for `app_user`. Tree-shaking would probably drop them. "Probably" is not the
// standard that file's own header sets for what a public prefix exposes, and
// one prop costs four strings per row in a payload that is already gated.
//
// -------------------------------------------------------------------------
// WHAT IT DOES WITH A REFUSAL: SHOWS IT, ONCE, AND STOPS
// -------------------------------------------------------------------------
//
// Every non-2xx renders the server's own `error` string and nothing else. No
// retry, no rewording, no mapping of status codes onto friendlier sentences.
// The three that matter are all deliberate prose somebody wrote in
// server/auth/admin-api.ts -- the last-admin 409, the no-such-user 404, the
// Management-API 503 -- and each says something the reader has to act on
// rather than something they have to interpret. A retry would be actively
// wrong for two of them: 409 will refuse again until the world changes, and
// the 503 is a tenant configuration that no number of attempts will fix.
//
// -------------------------------------------------------------------------
// THE SELF ROW IS DISABLED, AND THAT IS COURTESY, NOT SECURITY
// -------------------------------------------------------------------------
//
// The rule that actually holds is the last-admin one, and it lives inside the
// transaction that performs the change (db/roles.ts, `FOR UPDATE`), because a
// guard evaluated anywhere else is a guard two concurrent admins can both
// pass. `isSelf` stops the commonest way to lock yourself out of a deployment
// you are the only administrator of -- one misclick in a select -- and stops
// nothing else. An admin who is NOT the last one is allowed to demote
// themselves; that is a handover, and server/auth/admin-api.ts's header is
// explicit that refusing it would be paternalism rather than a control. So the
// 409 handling below is not a fallback for this: it is the path for every case
// `isSelf` was never about.
//
// -------------------------------------------------------------------------
// THE ROLE SELECT DOES NOT SAVE ON CHANGE, AND BUSY IS aria-disabled
// -------------------------------------------------------------------------
//
// A select that PATCHes from `onChange` saves on the first ArrowDown, because a
// keyboard user moving through the options fires `change` on every step -- one
// keystroke of browsing was one role change. The select and an "Apply" button
// sit in a <form>; only submit sends. And while a request is outstanding the
// controls are `aria-disabled` and guarded in the handlers rather than
// `disabled`: a `disabled` element drops focus to <body> the instant it is set,
// so the keyboard user who pressed Apply lost their place in a long table.
// `isSelf` stays a real `disabled` -- it never changes under the reader's
// hands, so there is no focus to lose.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ModuleLevel } from '../../db/modules.ts';
import type { Role } from '../../db/roles.ts';

/**
 * The words on the Timelines select.
 *
 * TYPE-ONLY IMPORT, VALUE LIST AS A PROP, for the reason the roles are: nothing
 * under db/ is imported for its value into a public chunk. The labels are
 * presentation, so they live here rather than on the server.
 */
const LEVEL_LABEL: Record<ModuleLevel, string> = {
  none: 'No access',
  read: 'Read',
  write: 'Write',
};

/** An admin holds write on every module, whatever the table says. */
const ADMIN_LEVEL_LABEL = 'Write (admin)';

const ADMIN_TIMELINES_REASON =
  'An admin has write access on every module, so there is nothing to set here.';

/**
 * What the browser is told when `fetch` itself rejected.
 *
 * IT DOES NOT CLAIM NOTHING HAPPENED, and the wording is chosen for that. A
 * rejected `fetch` means the RESPONSE never arrived; the request may well have
 * reached the server and committed. "Nothing was changed" would be a guess
 * presented as a fact, on a screen whose whole subject is who may read client
 * data. Reloading is the only thing that answers it.
 */
const NO_RESPONSE =
  'The browser did not get an answer, so this change may or may not have been applied. Reload the panel to see where things stand.';

/**
 * What the browser is told when a non-2xx carried no `error` string.
 *
 * Every refusal this app writes carries one (server/auth/admin-api.ts), so
 * reaching this sentence means the response came from something else -- a
 * proxy, a platform error page, a gateway timeout. The status is printed
 * because it is the only fact available and it is a number, not an echo of
 * anything submitted.
 */
const UNEXPLAINED = 'The server refused the change without saying why.';

/**
 * What a 401 is told, INSTEAD of the server's fixed refusal sentence.
 *
 * THE ONE STATUS THIS FILE DOES REWORD, and the exception is narrow enough to
 * state exactly. `requireAccess` answers one sentence for every refusal --
 * "Not signed in. Open this deployment in a browser, sign in, and try again."
 * -- because on `/api/state` a caller must not be able to tell "no session"
 * from "wrong role" from "misconfigured deployment".
 *
 * That reasoning does not reach here. This code only executes inside a panel
 * that ALREADY rendered, which required `admin`, so the browser running it has
 * already been told it is an administrator. There is nothing left to conceal
 * from it, and the week-long session expiring with the panel open is the one
 * way an admin sees a 401 -- at which point "not signed in, try again" read as
 * a permissions error is the confusing outcome, not the safe one.
 *
 * It links nowhere. A `/auth/login` link would navigate THIS tab, and the
 * panel has no unsaved state to lose, so reloading is the honest instruction
 * and it is one the reader can act on without a control.
 */
const SESSION_EXPIRED =
  'Your session has expired, so nothing was changed. Reload this page to sign in again.';

/**
 * One collection route, and the target in the body.
 *
 * NOT `/api/admin/users/<sub>`. db/adminWire.ts's header is the argument and
 * it is a privacy one: a `sub` identifies a person, and a URL is the least
 * private part of a request -- it reaches the access log of every proxy on the
 * path, Vercel's own request log, the browser's history, and the `Referer` of
 * anything the page loads next. A body reaches the handler and stops. This
 * file is the only caller, so the shape is written here once.
 */
const ENDPOINT = '/api/admin/users';

export interface UserActionsProps {
  /** The Auth0 `sub` this row acts on. Sent in the body of every request; never in the URL. */
  sub: string;
  /**
   * What a screen reader hears when a control names its target: the email if
   * the row has one, otherwise the `sub`.
   *
   * EVERY CONTROL CARRIES IT, because a table of buttons all called "Revoke" is
   * a list of identical links to anybody navigating by control rather than by
   * row -- the rows are what distinguishes them, and a rotor does not read
   * rows.
   */
  identity: string;
  /**
   * The role as the server last reported it.
   *
   * PASS IT AS AN EXPRESSION, NOT A STRING LITERAL. `jsx-a11y/aria-role` reads
   * any literal `role="..."` in JSX as the ARIA attribute and rejects a value
   * that is not an ARIA role -- it cannot tell a component prop apart from one.
   * `role={user.role}` is fine; `role="viewer"` is a lint error about
   * accessibility on a prop that has nothing to do with it.
   */
  role: Role;
  /** `revokedAt !== null`, decided on the server so this file never sees a timestamp. */
  revoked: boolean;
  /** Is this the row of the administrator who is looking at the panel? */
  isSelf: boolean;
  /** The four role names, in rank order. See the header for why they are a prop. */
  roles: readonly Role[];
  /** This user's Timelines level as the server last reported it (admins arrive as `write`). */
  timelines: ModuleLevel;
  /** The three level names, in rank order. A prop for the same reason `roles` is. */
  moduleLevels: readonly ModuleLevel[];
}

// The three inline objects that were here are `.state-act*` in app/states.css.

const SELF_REASON =
  'You are signed in as this account. Ask another administrator to change your own row.';

export function UserActions({
  sub,
  identity,
  role,
  revoked,
  isSelf,
  roles,
  timelines,
  moduleLevels,
}: UserActionsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [attempt, setAttempt] = useState<{ from: Role; to: Role } | null>(null);

  // A DERIVED VALUE, not a prop mirrored into state and not an effect -- the
  // two shapes this repo spent slice C14 removing from thirteen components.
  //
  // WHY THE SELECT CANNOT SIMPLY BE `value={role}`. A fully controlled select
  // bound to the server's role snaps straight back to the old value the
  // instant the reader picks a new one, sits there for as long as the PATCH
  // and the refresh take, and then flips forward. So a chosen role OVERRIDES
  // the prop while the request is outstanding.
  //
  // THE OVERRIDE REMEMBERS WHAT IT WAS BASED ON, which is what lets it expire
  // without a `setState` during render. Once the refreshed payload carries the
  // new role, `attempt.from` no longer matches and the prop wins again.
  //
  // ITS ONE RESIDUE, written down rather than left to be discovered: if a
  // SECOND administrator sets this row back to the role it started from, this
  // browser keeps showing the value it chose until something else re-renders
  // it. One stale select in a two-admin race, against a snap-back on every
  // single edit -- and the server is the authority either way.
  const shownRole = attempt !== null && attempt.from === role ? attempt.to : role;

  // The role the reader has picked but not applied. null = nothing pending.
  const [draft, setDraft] = useState<Role | null>(null);
  const selectValue = draft ?? shownRole;

  // The Timelines select follows the same draft-then-Apply shape, with the same
  // override-that-remembers-its-base so it does not snap back mid-request.
  const [levelAttempt, setLevelAttempt] = useState<{ from: ModuleLevel; to: ModuleLevel } | null>(
    null,
  );
  const shownLevel =
    levelAttempt !== null && levelAttempt.from === timelines ? levelAttempt.to : timelines;
  const [levelDraft, setLevelDraft] = useState<ModuleLevel | null>(null);
  const levelValue = levelDraft ?? shownLevel;
  const isAdminRow = role === 'admin';

  // Busy is announced and guarded, never `disabled` -- see the header.
  const ariaBusy = busy ? true : undefined;

  /**
   * One request, one refusal path, so the three controls cannot disagree about
   * what a 409 looks like.
   *
   * THE BODY IS PASSED WHOLE, INCLUDING THE `sub`, rather than merged in here.
   * db/adminWire.ts counts the keys -- `sub` plus exactly one change key for a
   * PATCH, `sub` alone for a DELETE -- so a helper that spread an extra field
   * in would turn a working action into a 400 that named the contract and not
   * the cause. Written out at each call site, the three bodies are readable
   * against that parser.
   *
   * `credentials: 'same-origin'` IS EXPLICIT rather than left to the default.
   * The default IS `same-origin` in every browser this deployment supports;
   * writing it is what stops a later edit that adds a header object or a
   * wrapper from quietly dropping the session cookie, which would turn every
   * action into the fixed 401 sentence with no clue as to why.
   */
  async function send(method: 'PATCH' | 'DELETE', body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      setError(NO_RESPONSE);
      setBusy(false);
      return false;
    }
    if (!response.ok) {
      setError(await refusalFrom(response));
      setBusy(false);
      return false;
    }
    // `router.refresh()` re-requests THIS route's RSC payload, so the row is
    // redrawn from `app_user` rather than from what the browser hoped
    // happened. It is the whole state update: nothing here writes the new role
    // into local state and calls it done.
    router.refresh();
    setBusy(false);
    return true;
  }

  async function changeRole(next: Role): Promise<void> {
    setAttempt({ from: role, to: next });
    const ok = await send('PATCH', { sub, role: next });
    // Put the control back where the SERVER says it is. Leaving a refused
    // choice on screen is how an admin walks away believing they promoted
    // somebody.
    if (!ok) setAttempt(null);
  }

  function submitRole(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (isSelf || busy || draft === null || draft === shownRole) return;
    const next = draft;
    setDraft(null);
    void changeRole(next);
  }

  async function changeLevel(next: ModuleLevel): Promise<void> {
    setLevelAttempt({ from: timelines, to: next });
    const ok = await send('PATCH', { sub, timelines: next });
    if (!ok) setLevelAttempt(null);
  }

  function submitLevel(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (isAdminRow || busy || levelDraft === null || levelDraft === shownLevel) return;
    const next = levelDraft;
    setLevelDraft(null);
    void changeLevel(next);
  }

  async function setRevoked(next: boolean): Promise<void> {
    await send('PATCH', { sub, revoked: next });
  }

  async function remove(): Promise<void> {
    const ok = await send('DELETE', { sub });
    // The confirmation stays open on a refusal, because the 503 the Management
    // API produces is the one message on this panel a reader most needs to
    // finish reading before the control it belongs to disappears.
    if (ok) setConfirmingDelete(false);
  }

  return (
    <div className="state-act" aria-busy={busy}>
      <form className="state-act__role" onSubmit={submitRole}>
        <select
          className="ui-select ui-select--sm"
          value={selectValue}
          disabled={isSelf}
          aria-disabled={ariaBusy}
          title={isSelf ? SELF_REASON : undefined}
          aria-label={`Role for ${identity}`}
          onChange={(event) => {
            // Matched against the list rather than cast. `event.target.value` is
            // a `string`, and `as Role` would be this file asserting something
            // about the DOM that a browser extension, an autofill or a future
            // edit to the options could make false -- with the wrong value going
            // straight into a PATCH body. A lookup that finds nothing does
            // nothing. Choosing only stages the value; the form's submit sends.
            const next = roles.find((candidate) => candidate === event.target.value);
            if (next !== undefined && !busy) setDraft(next);
          }}
        >
          {roles.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="ui-btn ui-btn--sm ui-btn--secondary"
          disabled={isSelf}
          aria-disabled={busy || draft === null || draft === shownRole ? true : undefined}
          title={isSelf ? SELF_REASON : undefined}
          aria-label={`Apply role for ${identity}`}
        >
          Apply
        </button>
      </form>

      <form className="state-act__role" onSubmit={submitLevel}>
        <select
          className="ui-select ui-select--sm"
          value={isAdminRow ? 'write' : levelValue}
          disabled={isAdminRow}
          aria-disabled={ariaBusy}
          title={isAdminRow ? ADMIN_TIMELINES_REASON : undefined}
          aria-label={`Project Planning level for ${identity}`}
          onChange={(event) => {
            const next = moduleLevels.find((candidate) => candidate === event.target.value);
            if (next !== undefined && !busy) setLevelDraft(next);
          }}
        >
          {moduleLevels.map((option) => (
            <option key={option} value={option}>
              {isAdminRow && option === 'write' ? ADMIN_LEVEL_LABEL : LEVEL_LABEL[option]}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="ui-btn ui-btn--sm ui-btn--secondary"
          disabled={isAdminRow}
          aria-disabled={
            busy || levelDraft === null || levelDraft === shownLevel ? true : undefined
          }
          title={isAdminRow ? ADMIN_TIMELINES_REASON : undefined}
          aria-label={`Apply Project Planning level for ${identity}`}
        >
          Apply
        </button>
      </form>

      <button
        type="button"
        className={`ui-btn ui-btn--sm ${revoked ? 'ui-btn--secondary' : 'ui-btn--destructive-ghost'}`}
        disabled={isSelf}
        aria-disabled={ariaBusy}
        title={isSelf ? SELF_REASON : undefined}
        aria-label={`${revoked ? 'Restore' : 'Revoke'} ${identity}`}
        onClick={() => {
          if (busy) return;
          void setRevoked(!revoked);
        }}
      >
        {revoked ? 'Restore' : 'Revoke'}
      </button>

      {confirmingDelete ? (
        <>
          <button
            type="button"
            className="ui-btn ui-btn--sm ui-btn--destructive"
            disabled={isSelf}
            aria-disabled={ariaBusy}
            aria-label={`Confirm deleting ${identity}`}
            onClick={() => {
              if (busy) return;
              void remove();
            }}
          >
            Confirm delete
          </button>
          <button
            type="button"
            className="ui-btn ui-btn--sm ui-btn--ghost"
            aria-disabled={ariaBusy}
            aria-label={`Keep ${identity}`}
            onClick={() => {
              if (busy) return;
              setConfirmingDelete(false);
            }}
          >
            Cancel
          </button>
        </>
      ) : (
        <button
          type="button"
          className="ui-btn ui-btn--sm ui-btn--ghost"
          disabled={isSelf}
          aria-disabled={ariaBusy}
          title={isSelf ? SELF_REASON : undefined}
          aria-label={`Delete ${identity}`}
          onClick={() => {
            if (busy) return;
            setError(null);
            setConfirmingDelete(true);
          }}
        >
          Delete
        </button>
      )}

      {/* Visible, not only a `title`. A tooltip is not announced by every
          screen reader, is unreachable by touch, and never appears at all for
          a keyboard user who tabs onto a disabled control -- which is exactly
          the reader most likely to wonder why nothing here responds. */}
      {isSelf ? <p className="state-act__note">{SELF_REASON}</p> : null}

      {/* Rendered only when there is something to say, so that an empty live
          region is not a permanent `role="alert"` in every row of the table.
          Inserting the node is what triggers the announcement. */}
      {error === null ? null : (
        <p role="alert" className="state-act__error">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The server's sentence, or a fixed one saying there was not a sentence.
 *
 * IT NEVER INVENTS A FRIENDLIER MESSAGE, with exactly one exception -- the 401
 * above, whose reasoning is written at `SESSION_EXPIRED`. Everything else this
 * app refuses with carries an `error` string written for the reader; if one is
 * missing, the response did not come from this app's handlers, and saying so
 * plainly is more useful than guessing what a gateway meant.
 *
 * IT APPENDS THE `reference` WHEN THERE IS ONE, and that is a decision this
 * surface can make that no other can. A reference is the eight characters
 * tying what the reader is looking at to the line `handleAdminDelete` wrote to
 * the server log -- the whole point of db/reference.ts. Everywhere else in
 * this app it is deliberately left out of anything a stranger might read;
 * here, the reader is an authenticated administrator of this deployment, and
 * without it the 503 is a fixed sentence they cannot connect to anything. It
 * is shape-checked before it is printed, so a body carrying a paragraph in
 * that field cannot render one.
 */
const REFERENCE_SHAPE = /^[A-Z0-9]{1,16}$/;

async function refusalFrom(response: Response): Promise<string> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    // A non-JSON body -- a proxy's HTML error page, or nothing at all. The
    // status below is then the only fact there is.
    return `${UNEXPLAINED} (HTTP ${response.status})`;
  }
  // Before the body is read, because the body for a 401 is the same fixed
  // sentence every other refusal in this app carries and it is the wrong one
  // to show an administrator whose session simply ran out.
  if (response.status === 401) return SESSION_EXPIRED;

  const message = readString(body, 'error');
  if (message === null) return `${UNEXPLAINED} (HTTP ${response.status})`;

  const reference = readString(body, 'reference');
  return reference !== null && REFERENCE_SHAPE.test(reference)
    ? `${message} (reference ${reference})`
    : message;
}

function readString(body: unknown, key: string): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === 'string' && value !== '' ? value : null;
}
