// What the panel's three controls do with an answer, and what they do without
// one.
//
// THE PROPERTY UNDER TEST IS NOT "THE UI WORKS". It is that this component is
// a courier. server/auth/admin-api.ts writes three refusals a human has to act
// on -- the last-admin 409, the no-such-user 404, and the 503 that says the
// Auth0 Management API is unreachable and NOTHING was deleted -- and each of
// them is useless the moment a client rewords it, retries it, or swallows it
// behind a spinner. So the sentences below are invented, distinctive, and
// asserted verbatim: a test that compared against an imported constant would
// still pass if this file learned to paraphrase, as long as it paraphrased the
// same constant.
//
// `router.refresh()` IS THE OTHER HALF, and it is asserted in both directions.
// It is the whole state update -- nothing here writes a role into local state
// and calls it done -- so calling it on a refusal would redraw a row as though
// a rejected change had landed, and NOT calling it on a success leaves the
// table showing the old value until somebody reloads. Both are silent
// failures, which is why both have a test.
//
// THE SELF ROW IS COURTESY AND THE TESTS SAY SO. `isSelf` disables the
// controls; the rule that actually holds is the last-admin one, inside the
// transaction that performs the change. That is why "the self row is disabled"
// and "a 409 is surfaced" are separate tests rather than two halves of one:
// they defend against different mistakes, and only the second one is load-
// bearing.

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_LEVELS } from '../../db/modules.ts';
import { ROLES } from '../../db/roles.ts';

// The repo's existing pattern (app/boundaries.test.tsx): `useRouter` needs an
// App Router context no unit render provides, so the mock supplies one and
// doubles as the assertion that the refresh half of every action fires.
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

import { UserActions } from './user-actions';

/** An invented identity in Auth0's own shape. Nothing here corresponds to a real one. */
const SUB = 'auth0|000000000000000000000042';
const IDENTITY = 'ada@example.test';
const ENDPOINT = '/api/admin/users';

// Written by "the server" for this test and nowhere else, so that asserting
// them verbatim proves relay rather than agreement with a constant this file
// could also have been taught to reword.
const REFUSED_409 = 'Sentence the server sent about the last administrator.';
const REFUSED_503 = 'Sentence the server sent about nothing having been deleted.';

const fetchMock = vi.fn();

/**
 * The shape this component actually reads off a response: `ok`, `status`,
 * `json()`.
 *
 * A LITERAL RATHER THAN A REAL `Response`, because which global `Response`
 * exists under vitest's jsdom environment is a property of the environment and
 * not of this component -- and a test that fails when that changes fails for
 * the wrong reason.
 */
function respond(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

/**
 * SPREAD RATHER THAN WRITTEN OUT AS JSX ATTRIBUTES, and the reason is a false
 * positive worth naming: `jsx-a11y/aria-role` fires on any literal `role="..."`
 * attribute, including one on a component whose `role` prop is a db/roles.ts
 * `Role` and has nothing to do with ARIA. It cannot see through an expression,
 * so an object does what a `eslint-disable` would, without switching the rule
 * off for the real attributes in this file.
 */
const DEFAULTS: Parameters<typeof UserActions>[0] = {
  sub: SUB,
  identity: IDENTITY,
  role: 'viewer',
  revoked: false,
  isSelf: false,
  roles: ROLES,
  timelines: 'none',
  moduleLevels: MODULE_LEVELS,
};

function row(overrides: Partial<typeof DEFAULTS> = {}) {
  return <UserActions {...DEFAULTS} {...overrides} />;
}

const applyButton = () => screen.getByRole('button', { name: `Apply role for ${IDENTITY}` });
const roleSelect = () => screen.getByRole('combobox', { name: `Role for ${IDENTITY}` });
const levelSelect = () =>
  screen.getByRole('combobox', { name: `Project Planning level for ${IDENTITY}` });
const applyLevelButton = () =>
  screen.getByRole('button', { name: `Apply Project Planning level for ${IDENTITY}` });

describe('UserActions', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    refresh.mockReset();
  });

  it('renders the server’s 409 in an alert and does NOT refresh the row', async () => {
    // THE LOAD-BEARING TEST. A refused demotion that redraws the table looks
    // exactly like a successful one for the half-second before the payload
    // arrives, and the payload says the role did not change -- so the reader
    // sees a flicker and concludes the panel is flaky rather than that they
    // were refused.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(409, { error: REFUSED_409 }));
    render(row({ role: 'admin' }));

    await user.selectOptions(roleSelect(), 'viewer');
    await user.click(applyButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_409);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does not send anything when the select merely changes', async () => {
    // ArrowDown on a focused select fires `change` on every step. Only Apply sends.
    const user = userEvent.setup();
    render(row({ role: 'admin' }));
    await user.selectOptions(roleSelect(), 'viewer');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('puts the select back where the server says it is after a refusal', async () => {
    // Leaving the rejected choice on screen is how an administrator walks away
    // believing they demoted somebody. The value has to return to the prop,
    // not to whatever was clicked.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(409, { error: REFUSED_409 }));
    render(row({ role: 'admin' }));

    await user.selectOptions(roleSelect(), 'viewer');
    await user.click(applyButton());
    await screen.findByRole('alert');

    expect(roleSelect()).toHaveValue('admin');
  });

  it('surfaces the 503 that says nothing was deleted, rather than a retry', async () => {
    // server/auth/management.ts measured this: the deployment cannot reach the
    // Management API at all today, so DELETE always lands here. The message is
    // the only thing telling the reader to use Revoke instead, and a retry
    // would be wrong -- a tenant configuration change is what fixes it.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(503, { error: REFUSED_503, reference: 'ABC123' }));
    render(row());

    await user.click(screen.getByRole('button', { name: `Delete ${IDENTITY}` }));
    await user.click(screen.getByRole('button', { name: `Confirm deleting ${IDENTITY}` }));

    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_503);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();

    // `parseAdminTarget` refuses anything but `{"sub": …}` -- a DELETE that
    // also carried a role would be two operations in one body, which is the
    // shape it exists to make impossible.
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(String(init.body))).toEqual({ sub: SUB });
  });

  it('refreshes exactly once on a successful role change, and sends exactly one key', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: { sub: SUB, role: 'editor' } }));
    render(row());

    await user.selectOptions(roleSelect(), 'editor');
    await user.click(applyButton());

    await waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    expect(screen.queryByRole('alert')).toBeNull();

    // The contract db/adminWire.ts parses: `sub` plus exactly one change key,
    // counted, so an extra field is a 400 rather than a silent partial edit.
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('PATCH');
    expect(init.credentials).toBe('same-origin');
    expect(JSON.parse(String(init.body))).toEqual({ sub: SUB, role: 'editor' });
  });

  it('never puts the identifier in the URL', async () => {
    // A privacy property, not a formatting one, and the reason there is no
    // dynamic route segment on this surface: a URL reaches the access log of
    // every proxy on the path, Vercel's request log, the browser's history and
    // the `Referer` of whatever the page loads next. A body reaches the
    // handler and stops. db/adminWire.ts's header is the argument; this is
    // what stops the client drifting back to `/api/admin/users/<sub>`.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: { sub: SUB } }));
    render(row());

    await user.click(screen.getByRole('button', { name: `Revoke ${IDENTITY}` }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledOnce();
    });
    for (const [url] of fetchMock.mock.calls as [string][]) {
      expect(url).not.toContain('auth0');
      expect(url).not.toContain('%7C');
      expect(url).toBe(ENDPOINT);
    }
  });

  it('sends {"revoked": true} and refreshes once when Revoke is pressed', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: { sub: SUB } }));
    render(row());

    await user.click(screen.getByRole('button', { name: `Revoke ${IDENTITY}` }));

    await waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ sub: SUB, revoked: true });
  });

  it('offers Restore, not Revoke, on a row that is already revoked', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: { sub: SUB } }));
    render(row({ revoked: true }));

    await user.click(screen.getByRole('button', { name: `Restore ${IDENTITY}` }));

    await waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ sub: SUB, revoked: false });
  });

  it('does not delete on the first click', async () => {
    // The confirm step is the only thing between a misclick and the one
    // irreversible operation on the page.
    const user = userEvent.setup();
    render(row());

    await user.click(screen.getByRole('button', { name: `Delete ${IDENTITY}` }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: `Confirm deleting ${IDENTITY}` }),
    ).toBeInTheDocument();
  });

  it('disables every control on the signed-in administrator’s own row', () => {
    render(row({ isSelf: true }));

    expect(roleSelect()).toBeDisabled();
    expect(screen.getByRole('button', { name: `Revoke ${IDENTITY}` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `Delete ${IDENTITY}` })).toBeDisabled();
  });

  it('says why its own row is disabled in visible text, not only a tooltip', () => {
    // A `title` is not announced by every screen reader, is unreachable by
    // touch, and never appears for a keyboard user who tabs onto a disabled
    // control -- which is the reader most likely to be wondering.
    const { container } = render(row({ isSelf: true }));
    expect(container.textContent ?? '').toContain('You are signed in as this account');
  });

  it('names the identity in every control, because the rows are otherwise identical', () => {
    // A screen reader's control list is flat: five rows of "Revoke" is five
    // links to nowhere in particular. The row is what tells them apart, and a
    // rotor does not read rows.
    render(row());
    for (const control of screen.getAllByRole('button')) {
      expect(control).toHaveAccessibleName(new RegExp(IDENTITY.replace('.', '\\.')));
    }
    expect(roleSelect()).toHaveAccessibleName(new RegExp(IDENTITY.replace('.', '\\.')));
  });

  it('marks the row aria-disabled (not disabled) while a request is in flight, so one click is one change', async () => {
    const user = userEvent.setup();
    let release: (value: unknown) => void = () => {};
    fetchMock.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    render(row());

    await user.click(screen.getByRole('button', { name: `Revoke ${IDENTITY}` }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: `Revoke ${IDENTITY}` })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    });
    expect(roleSelect()).toHaveAttribute('aria-disabled', 'true');
    // aria-disabled, not disabled: a disabled control drops focus to <body>.
    expect(roleSelect()).not.toBeDisabled();

    release(respond(200, { user: { sub: SUB } }));
    await waitFor(() => {
      expect(refresh).toHaveBeenCalledOnce();
    });
  });

  it('says the answer never arrived when fetch itself rejects, and claims nothing about the change', async () => {
    // A rejected `fetch` means the RESPONSE was lost, not that the request
    // was. "Nothing was changed" would be a guess presented as a fact on the
    // page that decides who reads client data.
    const user = userEvent.setup();
    fetchMock.mockRejectedValue(new Error('offline'));
    render(row());

    await user.click(screen.getByRole('button', { name: `Revoke ${IDENTITY}` }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/may or may not have been applied/i);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('prints the status when a refusal carried no sentence at all', async () => {
    // Everything this app refuses with carries an `error`; reaching this means
    // the response came from a proxy or a platform error page. Saying so
    // plainly beats inventing what a gateway meant.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: () => Promise.reject(new Error('not json')),
    });
    render(row());

    await user.click(screen.getByRole('button', { name: `Revoke ${IDENTITY}` }));

    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 502');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('shows no alert until something is refused', () => {
    // The live region is rendered only when it has something to say, so that
    // a table of fifteen rows is not fifteen empty `role="alert"` nodes -- and
    // so that inserting it is what triggers the announcement.
    render(row());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers exactly the four roles db/roles.ts declares, in rank order', () => {
    render(row());
    expect(
      within(roleSelect())
        .getAllByRole('option')
        .map((option) => (option as HTMLOptionElement).value),
    ).toEqual([...ROLES]);
  });

  it('rewords a 401 rather than showing the fixed refusal sentence', async () => {
    // The one status this component rewords, and the reasoning is narrow: this
    // code only runs inside a panel that already rendered, which required
    // `admin`, so there is nothing left to conceal from this browser. An
    // week-long session expiring with the panel open is the only way an admin
    // sees a 401, and "Not signed in. Open this deployment in a browser..."
    // reads as a permissions error at exactly that moment.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      respond(401, {
        error: 'Not signed in. Open this deployment in a browser, sign in, and try again.',
      }),
    );
    render(row());
    await user.click(screen.getByRole('button', { name: `Revoke ${IDENTITY}` }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/session has expired/i);
    expect(alert).toHaveTextContent(/reload/i);
    expect(alert).not.toHaveTextContent(/Not signed in\./);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('appends the reference on a 503, so the screenshot ties to the server log', async () => {
    // The eight characters db/reference.ts exists to produce. Everywhere else
    // in this app they are kept out of anything a stranger might read; the
    // reader here is an authenticated administrator, and without it the 503 is
    // a fixed sentence they cannot connect to anything.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(503, { error: REFUSED_503, reference: 'M4K7QZ1' }));
    render(row());
    await user.click(screen.getByRole('button', { name: `Delete ${IDENTITY}` }));
    await user.click(screen.getByRole('button', { name: `Confirm deleting ${IDENTITY}` }));

    expect(await screen.findByRole('alert')).toHaveTextContent('reference M4K7QZ1');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does NOT print a reference that is not shaped like one', async () => {
    // Shape-checked before it is rendered, so a body carrying a paragraph --
    // or a sentence naming the tenant -- in that field cannot put it on
    // screen.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(
      respond(503, { error: REFUSED_503, reference: 'https://icfg-tenant.example/api/v2/' }),
    );
    render(row());
    await user.click(screen.getByRole('button', { name: `Delete ${IDENTITY}` }));
    await user.click(screen.getByRole('button', { name: `Confirm deleting ${IDENTITY}` }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(REFUSED_503);
    expect(alert).not.toHaveTextContent(/icfg-|reference /);
  });
});

describe('UserActions: the Project Planning level', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    refresh.mockReset();
  });

  it('offers No access, Read and Write, showing the server s current level', () => {
    render(row({ timelines: 'read' }));
    expect(levelSelect()).toHaveValue('read');
    expect(Array.from(levelSelect().querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      'No access',
      'Read',
      'Write',
    ]);
  });

  it('uses the house select and button classes', () => {
    render(row());
    expect(levelSelect()).toHaveClass('ui-select', 'ui-select--sm');
    expect(applyLevelButton()).toHaveClass('ui-btn');
  });

  it('sends nothing until Apply, then PATCHes exactly {sub, timelines} and refreshes', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: {} }));
    render(row());

    await user.selectOptions(levelSelect(), 'write');
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(applyLevelButton());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ sub: SUB, timelines: 'write' });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('does not send when the chosen level is the current one', async () => {
    const user = userEvent.setup();
    render(row({ timelines: 'read' }));
    await user.selectOptions(levelSelect(), 'read');
    await user.click(applyLevelButton());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('relays the server s refusal verbatim, does not refresh, and restores the select', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(404, { error: REFUSED_409 }));
    render(row({ timelines: 'none' }));

    await user.selectOptions(levelSelect(), 'write');
    await user.click(applyLevelButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_409);
    expect(refresh).not.toHaveBeenCalled();
    expect(levelSelect()).toHaveValue('none');
  });

  it('says the session expired on a 401, as the other controls do', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(401, { error: 'fixed sentence' }));
    render(row());
    await user.selectOptions(levelSelect(), 'read');
    await user.click(applyLevelButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Your session has expired');
  });

  it('says the answer may be missing when fetch rejects', async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValue(new Error('offline'));
    render(row());
    await user.selectOptions(levelSelect(), 'read');
    await user.click(applyLevelButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('may or may not have been applied');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('disables the select and Apply on an admin row, showing Write (admin)', async () => {
    const user = userEvent.setup();
    render(row({ role: 'admin', timelines: 'write' }));
    expect(levelSelect()).toBeDisabled();
    expect(levelSelect()).toHaveValue('write');
    expect(screen.getByRole('option', { name: 'Write (admin)' })).toBeInTheDocument();
    expect(applyLevelButton()).toBeDisabled();
    await user.click(applyLevelButton());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the role form working beside it (a role change sends role, not timelines)', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: {} }));
    render(row({ role: 'viewer', timelines: 'read' }));
    await user.selectOptions(roleSelect(), 'editor');
    await user.click(applyButton());
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ sub: SUB, role: 'editor' });
  });
});
