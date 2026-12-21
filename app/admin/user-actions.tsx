'use client';

// One row's controls: a level per page, admin on or off, revoke, delete.
//
// THE ONLY CLIENT COMPONENT IN THE PANEL. app/admin/page.tsx is a Server
// Component that reads `app_user` and `user_page_access` and renders the table;
// this renders the cells of a row that a reader can change, as a fragment of
// `<td>`s inside the server's `<tr>`. Everything it shows arrives as props
// decided on the server, so a reader with the devtools open can change nothing
// by editing state. What they can do is call the endpoint directly, which is
// why server/auth/admin-api.ts re-checks everything below and why nothing here
// is load-bearing for authorisation.
//
// -------------------------------------------------------------------------
// NOTHING UNDER db/ IS IMPORTED
// -------------------------------------------------------------------------
//
// A value imported here lands in a chunk under `/_next/static/`, which
// server/auth/gate.ts's `PUBLIC_PREFIXES` serves to anybody. The page list
// comes from src/domain/pages.ts, which imports nothing, holds nothing but the
// eight page names and their labels, and is already in the bar's chunk. The
// workspace names come from src/components/topnav/workspaces.ts (it imports only
// pages.ts) and ./grid-head.tsx (the same). db/ modules carry SQL next to their
// exports, so they stay out.
//
// -------------------------------------------------------------------------
// WHAT IT DOES WITH A REFUSAL: SHOWS IT, ONCE, AND STOPS
// -------------------------------------------------------------------------
//
// Every non-2xx renders the server's own `error` string. No retry, no mapping
// of status codes onto friendlier sentences: the 409s (last admin; an admin's
// row has no page grants), the 404 and the Management-API 503 are prose written
// in server/auth/admin-api.ts for the reader to act on. A row saving several
// pages names the page a refusal belongs to, and which pages were saved before
// it and which were not sent -- context around the server's sentence, never a
// rewording of it.
//
// -------------------------------------------------------------------------
// THE SELF ROW IS DISABLED, AND THAT IS COURTESY, NOT SECURITY
// -------------------------------------------------------------------------
//
// The rule that holds is the last-admin one, inside the transaction that
// performs the change (db/roles.ts, `FOR UPDATE`). `isSelf` stops the
// commonest way to lock yourself out -- one misclick on your own row -- and
// nothing else. An admin who is not the last one may hand over; refusing that
// would be paternalism rather than a control.
//
// -------------------------------------------------------------------------
// A SELECT ONLY STAGES; SAVE SENDS. BUSY IS aria-disabled
// -------------------------------------------------------------------------
//
// A select that PATCHes from `onChange` saves on the first ArrowDown, because
// a keyboard user moving through the options fires `change` on every step. So
// choosing a level marks the cell as changed and the row offers "Save" and
// "Discard"; one press of Save sends one PATCH per changed page, in the bar's
// order, because the wire takes one page per request (db/adminWire.ts says
// why). Admin and Delete ask for a second press, because each changes more
// than one page at once. While a request is outstanding the controls are
// `aria-disabled` and guarded in the handlers rather than `disabled`: a
// `disabled` element drops focus to <body> the instant it is set. `isSelf`
// stays a real `disabled`; it never changes under the reader's hands.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  PAGE_CHOICES,
  PAGE_LABEL,
  PAGES,
  PLANNING_PAGES,
  type PageGrants,
  type PageId,
  type PageLevel,
} from '@/domain/pages';
import { WORKSPACE_LABEL } from '@/components/topnav/workspaces';
import { workspaceOf } from './workspace-of';

/** The words in each grant select. */
const LEVEL_LABEL: Readonly<Record<PageLevel, string>> = {
  none: 'None',
  view: 'View',
  edit: 'Edit',
};

/**
 * What the browser is told when `fetch` itself rejected.
 *
 * IT DOES NOT CLAIM NOTHING HAPPENED. A rejected `fetch` means the RESPONSE
 * never arrived; the request may well have reached the server and committed.
 * Reloading is the only thing that answers it.
 */
const NO_RESPONSE =
  'The browser did not get an answer, so this change may or may not have been applied. Reload the panel to see where things stand.';

/**
 * What the browser is told when a non-2xx carried no `error` string. Every
 * refusal this app writes carries one, so reaching this means a proxy or a
 * platform error page answered. The status is the only fact available.
 */
const UNEXPLAINED = 'The server refused the change without saying why.';

/**
 * What a 401 is told, INSTEAD of the server's fixed refusal sentence.
 *
 * THE ONE STATUS THIS FILE REWORDS. `requireAccess` answers one sentence for
 * every refusal so that `/api/state` cannot tell "no session" from "wrong
 * grant". That reasoning does not reach here: this code only runs inside a
 * panel that already rendered for an admin, so there is nothing left to
 * conceal, and the session expiring with the panel open is the one way an
 * admin sees a 401. It links nowhere: the panel has no unsaved state worth a
 * control, so reloading is the honest instruction.
 */
const SESSION_EXPIRED =
  'Your session has expired, so nothing was changed. Reload this page to sign in again.';

/**
 * One collection route, and the target in the body. NOT `/api/admin/users/<sub>`:
 * a `sub` identifies a person, and a URL reaches every proxy's access log, the
 * browser's history and the `Referer` of whatever loads next (db/adminWire.ts).
 */
const ENDPOINT = '/api/admin/users';

const SELF_REASON =
  'You are signed in as this account. Ask another administrator to change your own row.';

/** Said beside "Confirm remove admin", because the row's grants reappear. */
const REMOVE_ADMIN_NOTE =
  'Without admin this account opens only the pages granted to it one by one, which start at None.';

/** Said beside "Confirm make admin". */
const MAKE_ADMIN_NOTE = 'An admin can edit every page and open this one.';

export interface UserActionsProps {
  /** The Auth0 `sub` this row acts on. Sent in the body of every request; never in the URL. */
  sub: string;
  /**
   * What a screen reader hears when a control names its target. EVERY CONTROL
   * CARRIES IT: a screen reader's control list is flat, and a table of selects
   * all called "Team" is a list of identical controls to anybody navigating by
   * control rather than by row.
   */
  identity: string;
  /** Is this row an admin? Then it has no page grants to set. */
  admin: boolean;
  /** `revokedAt !== null`, decided on the server so this file never sees a timestamp. */
  revoked: boolean;
  /** Is this the row of the administrator who is looking at the panel? */
  isSelf: boolean;
  /** The row's stored level on every page (an admin's arrives as edit everywhere and is not shown). */
  pages: PageGrants;
}

type Levels = Partial<Record<PageId, PageLevel>>;

function sameGrants(a: PageGrants, b: PageGrants): boolean {
  return PAGES.every((p) => a[p] === b[p]);
}

function listOf(pages: readonly PageId[]): string {
  return pages.map((p) => PAGE_LABEL[p]).join(', ');
}

/** The choices a cell offers: the page's own, plus the stored level if it is not one of them. */
function choicesFor(page: PageId, current: PageLevel): readonly PageLevel[] {
  const own = PAGE_CHOICES[page];
  return own.includes(current) ? own : [...own, current];
}

export function UserActions({ sub, identity, admin, revoked, isSelf, pages }: UserActionsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'admin' | 'delete' | null>(null);

  // Levels chosen but not saved. Empty = nothing pending.
  const [drafts, setDrafts] = useState<Levels>({});

  // WHAT WAS SAVED, SHOWN UNTIL THE REFRESH ARRIVES, and remembering what it was
  // based on so it expires without an effect: once the refreshed `pages` differs
  // from `base`, the prop wins again. Without it a saved cell snaps back to the
  // old level for as long as the refresh takes, then flips forward. Its one
  // residue: a second administrator setting the row back to exactly `base`
  // leaves this browser showing its own save until something re-renders it.
  const [applied, setApplied] = useState<{ base: PageGrants; levels: Levels } | null>(null);
  const shown: PageGrants =
    applied !== null && sameGrants(applied.base, pages) ? { ...pages, ...applied.levels } : pages;

  const changed = PAGES.filter((p) => drafts[p] !== undefined && drafts[p] !== shown[p]);

  // Busy is announced and guarded, never `disabled` -- see the header.
  const ariaBusy = busy ? true : undefined;

  /**
   * One request: `null` when it succeeded, otherwise the sentence to show.
   *
   * THE BODY IS PASSED WHOLE, INCLUDING THE `sub`. db/adminWire.ts counts the
   * keys, so a helper that spread an extra field in would turn a working action
   * into a 400. `credentials: 'same-origin'` is explicit so a later edit that
   * adds a wrapper cannot quietly drop the session cookie.
   */
  async function request(
    method: 'PATCH' | 'DELETE',
    body: Record<string, unknown>,
  ): Promise<string | null> {
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      return NO_RESPONSE;
    }
    return response.ok ? null : refusalFrom(response);
  }

  /**
   * One action, one refusal path. `router.refresh()` re-requests this route's
   * RSC payload, so the row is redrawn from the database rather than from what
   * the browser hoped happened; it is the whole state update, and it runs only
   * on success, because a refresh after a refusal looks like the change landed.
   */
  async function act(method: 'PATCH' | 'DELETE', body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    const refused = await request(method, body);
    if (refused === null) router.refresh();
    else setError(refused);
    setBusy(false);
    return refused === null;
  }

  function choose(page: PageId, value: string): void {
    if (busy) return;
    // Matched against the list rather than cast: `as PageLevel` would assert
    // something about the DOM that an extension or a future edit to the options
    // could make false, with the wrong value going into a PATCH body.
    const level = choicesFor(page, shown[page]).find((candidate) => candidate === value);
    if (level === undefined) return;
    setDrafts((prev) => {
      const next = { ...prev };
      if (level === shown[page]) delete next[page];
      else next[page] = level;
      return next;
    });
  }

  async function save(): Promise<void> {
    if (busy || changed.length === 0) return;
    const base = pages;
    const queue = changed.map((page) => ({ page, level: drafts[page]! }));
    setDrafts({});
    setBusy(true);
    setError(null);
    const saved: Levels = {};
    const savedPages: PageId[] = [];
    for (const [index, { page, level }] of queue.entries()) {
      const refused = await request('PATCH', { sub, page, level });
      if (refused !== null) {
        // The refused cell goes back to the server's level: leaving it on
        // screen is how an administrator walks away believing they granted it.
        const unsent = queue.slice(index + 1).map((item) => item.page);
        setError(
          queue.length === 1
            ? refused
            : [
                `Not saved: ${PAGE_LABEL[page]}. ${refused}`,
                savedPages.length > 0 ? `Saved before it: ${listOf(savedPages)}.` : null,
                unsent.length > 0 ? `Not sent: ${listOf(unsent)}.` : null,
              ]
                .filter((part) => part !== null)
                .join(' '),
        );
        break;
      }
      saved[page] = level;
      savedPages.push(page);
      setApplied({ base, levels: { ...saved } });
    }
    if (savedPages.length > 0) router.refresh();
    setBusy(false);
  }

  async function setAdmin(next: boolean): Promise<void> {
    const ok = await act('PATCH', { sub, admin: next });
    if (ok) {
      setConfirming(null);
      setDrafts({});
    }
  }

  async function remove(): Promise<void> {
    const ok = await act('DELETE', { sub });
    // The confirmation stays open on a refusal: the Management API's 503 is the
    // message a reader most needs to finish reading before its control goes.
    if (ok) setConfirming(null);
  }

  const grantCells = admin ? (
    // ONE CELL ACROSS THE GRID, not eight "Edit"s: an admin's row has nothing
    // to set page by page, and saying it once is what makes the admin rows
    // stand out from the rows somebody has to decide about.
    <td colSpan={PAGES.length} className="state-grant__all">
      Admin: edit on every page, and this one
    </td>
  ) : (
    PAGES.map((page) => {
      const value = drafts[page] ?? shown[page];
      const isChanged = drafts[page] !== undefined && drafts[page] !== shown[page];
      const workspace = WORKSPACE_LABEL[workspaceOf(page)];
      // The workspace's tint and its line are classes on the cell, so the grid's
      // header band and its body cells agree on which page is in which group.
      const classes = [
        'state-grant',
        workspaceOf(page) === 'financials' ? 'state-grant--financials' : null,
        page === PLANNING_PAGES[0] ? 'state-grant--ws' : null,
      ]
        .filter((name) => name !== null)
        .join(' ');
      return (
        <td key={page} className={classes}>
          <select
            className={`ui-select ui-select--sm state-grant__select state-grant__select--${value}${isChanged ? ' state-grant__select--changed' : ''}`}
            value={value}
            aria-disabled={ariaBusy}
            aria-label={`${PAGE_LABEL[page]} access for ${identity}`}
            title={`${workspace} · ${PAGE_LABEL[page]} access`}
            onChange={(event) => choose(page, event.target.value)}
          >
            {choicesFor(page, shown[page]).map((level) => (
              <option key={level} value={level}>
                {LEVEL_LABEL[level]}
              </option>
            ))}
          </select>
          {isChanged ? <span className="state-grant__mark">changed</span> : null}
        </td>
      );
    })
  );

  return (
    <>
      {grantCells}
      <td className="state-admin__right">
        <div className="state-act" aria-busy={busy}>
          {changed.length > 0 ? (
            <div className="state-act__group">
              <button
                type="button"
                className="ui-btn ui-btn--sm ui-btn--primary"
                aria-disabled={ariaBusy}
                aria-label={`Save ${changed.length === 1 ? '1 change' : `${changed.length} changes`} for ${identity}`}
                onClick={() => void save()}
              >
                Save {changed.length === 1 ? '1 change' : `${changed.length} changes`}
              </button>
              <button
                type="button"
                className="ui-btn ui-btn--sm ui-btn--ghost"
                aria-disabled={ariaBusy}
                aria-label={`Discard changes for ${identity}`}
                onClick={() => {
                  if (!busy) setDrafts({});
                }}
              >
                Discard
              </button>
            </div>
          ) : null}

          {confirming === 'admin' ? (
            <div className="state-act__group">
              <button
                type="button"
                className={`ui-btn ui-btn--sm ${admin ? 'ui-btn--destructive' : 'ui-btn--primary'}`}
                aria-disabled={ariaBusy}
                aria-label={`Confirm ${admin ? 'removing admin from' : 'making admin'} ${identity}`}
                onClick={() => {
                  if (!busy) void setAdmin(!admin);
                }}
              >
                {admin ? 'Confirm remove admin' : 'Confirm make admin'}
              </button>
              <button
                type="button"
                className="ui-btn ui-btn--sm ui-btn--ghost"
                aria-disabled={ariaBusy}
                aria-label={`Cancel the admin change for ${identity}`}
                onClick={() => {
                  if (!busy) setConfirming(null);
                }}
              >
                Cancel
              </button>
              <p className="state-act__note">{admin ? REMOVE_ADMIN_NOTE : MAKE_ADMIN_NOTE}</p>
            </div>
          ) : (
            <button
              type="button"
              className="ui-btn ui-btn--sm ui-btn--secondary"
              disabled={isSelf}
              aria-disabled={ariaBusy}
              title={isSelf ? SELF_REASON : undefined}
              aria-label={`${admin ? 'Remove admin from' : 'Make admin'} ${identity}`}
              onClick={() => {
                if (busy) return;
                setError(null);
                setConfirming('admin');
              }}
            >
              {admin ? 'Remove admin' : 'Make admin'}
            </button>
          )}

          <button
            type="button"
            className={`ui-btn ui-btn--sm ${revoked ? 'ui-btn--secondary' : 'ui-btn--destructive-ghost'}`}
            disabled={isSelf}
            aria-disabled={ariaBusy}
            title={isSelf ? SELF_REASON : undefined}
            aria-label={`${revoked ? 'Restore' : 'Revoke'} ${identity}`}
            onClick={() => {
              if (!busy) void act('PATCH', { sub, revoked: !revoked });
            }}
          >
            {revoked ? 'Restore' : 'Revoke'}
          </button>

          {confirming === 'delete' ? (
            <div className="state-act__group">
              <button
                type="button"
                className="ui-btn ui-btn--sm ui-btn--destructive"
                disabled={isSelf}
                aria-disabled={ariaBusy}
                aria-label={`Confirm deleting ${identity}`}
                onClick={() => {
                  if (!busy) void remove();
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
                  if (!busy) setConfirming(null);
                }}
              >
                Cancel
              </button>
            </div>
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
                setConfirming('delete');
              }}
            >
              Delete
            </button>
          )}

          {/* Visible, not only a `title`: a tooltip is not announced by every
              screen reader, is unreachable by touch, and never appears for a
              keyboard user who tabs onto a disabled control. */}
          {isSelf ? <p className="state-act__note">{SELF_REASON}</p> : null}

          {/* Rendered only when there is something to say, so an empty live
              region is not a permanent `role="alert"` in every row. Inserting
              the node is what triggers the announcement. */}
          {error === null ? null : (
            <p role="alert" className="state-act__error">
              {error}
            </p>
          )}
        </div>
      </td>
    </>
  );
}

/**
 * The server's sentence, or a fixed one saying there was not a sentence.
 *
 * IT APPENDS THE `reference` WHEN THERE IS ONE: the characters tying what the
 * reader sees to the line `handleAdminDelete` wrote to the server log
 * (db/reference.ts). Kept out of anything a stranger might read elsewhere; here
 * the reader is an authenticated administrator. Shape-checked first, so a body
 * carrying a paragraph in that field cannot render one.
 */
const REFERENCE_SHAPE = /^[A-Z0-9]{1,16}$/;

async function refusalFrom(response: Response): Promise<string> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return `${UNEXPLAINED} (HTTP ${response.status})`;
  }
  // Before the body is read: a 401's body is the fixed sentence every refusal
  // in this app carries, the wrong one for an admin whose session ran out.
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
