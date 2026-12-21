// What a row's controls do with an answer, and what they do without one.
//
// THE PROPERTY UNDER TEST IS NOT "THE UI WORKS". It is that this component is
// a courier. server/auth/admin-api.ts writes refusals a human has to act on --
// the last-admin 409, the no-such-user 404, and the 503 that says the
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
import { ALL_EDIT, NO_GRANTS, PAGE_LABEL, PAGES, type PageGrants } from '@/domain/pages';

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
 * The shape this component reads off a response: `ok`, `status`, `json()`. A
 * literal rather than a real `Response`, so a change to jsdom's globals cannot
 * fail these tests for the wrong reason.
 */
function respond(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

const DEFAULTS: Parameters<typeof UserActions>[0] = {
  sub: SUB,
  identity: IDENTITY,
  admin: false,
  revoked: false,
  isSelf: false,
  pages: NO_GRANTS,
};

/** The cells are `<td>`s, so they render inside a row, as on the page. */
function row(overrides: Partial<typeof DEFAULTS> = {}) {
  return (
    <table>
      <tbody>
        <tr>
          <UserActions {...DEFAULTS} {...overrides} />
        </tr>
      </tbody>
    </table>
  );
}

function grants(
  levels: Partial<Record<keyof PageGrants, PageGrants[keyof PageGrants]>>,
): PageGrants {
  return { ...NO_GRANTS, ...levels };
}

const cell = (page: keyof PageGrants) =>
  screen.getByRole('combobox', { name: `${PAGE_LABEL[page]} access for ${IDENTITY}` });
const saveButton = () =>
  screen.getByRole('button', { name: new RegExp(`^Save .* for ${IDENTITY}`) });
const bodies = () =>
  (fetchMock.mock.calls as [string, RequestInit][]).map(([, init]) =>
    JSON.parse(String(init.body)),
  );

function stubFetch() {
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    refresh.mockReset();
  });
}

describe('UserActions: the grant cells', () => {
  stubFetch();

  it('draws one labelled select per page, in the bar order, showing the stored level', () => {
    render(row({ pages: grants({ team: 'edit', roadmap: 'view' }) }));
    const selects = screen.getAllByRole('combobox');
    expect(selects.map((s) => s.getAttribute('aria-label'))).toEqual(
      PAGES.map((p) => `${PAGE_LABEL[p]} access for ${IDENTITY}`),
    );
    expect(cell('team')).toHaveValue('edit');
    expect(cell('roadmap')).toHaveValue('view');
    expect(cell('contracting')).toHaveValue('none');
  });

  it('says the workspace and page in a hover title, so a sighted pointer user is told too', () => {
    render(row({ pages: NO_GRANTS }));
    expect(cell('team')).toHaveAttribute('title', 'Financials · Team access');
    expect(cell('project_planning')).toHaveAttribute('title', 'Planning · Project Planning access');
    expect(cell('financials_settings')).toHaveAttribute(
      'title',
      'Financials · Financials settings access',
    );
  });

  it('offers only the levels each page can hold: Roadmap has no Edit, Planning settings no View', () => {
    render(row());
    const options = (page: keyof PageGrants) =>
      within(cell(page))
        .getAllByRole('option')
        .map((o) => o.textContent);
    expect(options('team')).toEqual(['None', 'View', 'Edit']);
    expect(options('roadmap')).toEqual(['None', 'View']);
    expect(options('planning_settings')).toEqual(['None', 'Edit']);
  });

  it('still shows a stored level the page does not offer, rather than lying with the first option', () => {
    // The wire accepts any level, so `npm run role set --page roadmap --level
    // edit` can store one. A select whose value matches no option shows its
    // first, which would draw this row as None.
    render(row({ pages: grants({ roadmap: 'edit' }) }));
    expect(cell('roadmap')).toHaveValue('edit');
  });

  it('sends nothing when a select changes; it marks the cell and offers Save', async () => {
    const user = userEvent.setup();
    render(row());
    await user.selectOptions(cell('estimates'), 'view');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cell('estimates')).toHaveClass('state-grant__select--changed');
    expect(saveButton()).toHaveTextContent('Save 1 change');
  });

  it('drops the mark when the select goes back to the stored level', async () => {
    const user = userEvent.setup();
    render(row({ pages: grants({ team: 'view' }) }));
    await user.selectOptions(cell('team'), 'edit');
    await user.selectOptions(cell('team'), 'view');
    expect(cell('team')).not.toHaveClass('state-grant__select--changed');
    expect(screen.queryByRole('button', { name: /^Save / })).toBeNull();
  });

  it('Save sends one {sub, page, level} per changed page, in the bar order, then refreshes once', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: {} }));
    render(row());

    await user.selectOptions(cell('project_planning'), 'edit');
    await user.selectOptions(cell('team'), 'view');
    expect(saveButton()).toHaveTextContent('Save 2 changes');
    await user.click(saveButton());

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(bodies()).toEqual([
      { sub: SUB, page: 'team', level: 'view' },
      { sub: SUB, page: 'project_planning', level: 'edit' },
    ]);
    for (const [url, init] of fetchMock.mock.calls as [string, RequestInit][]) {
      expect(url).toBe(ENDPOINT);
      expect(init.method).toBe('PATCH');
      expect(init.credentials).toBe('same-origin');
    }
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps showing the saved level until the refreshed row arrives, instead of snapping back', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: {} }));
    const { rerender } = render(row());

    await user.selectOptions(cell('team'), 'edit');
    await user.click(saveButton());
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(cell('team')).toHaveValue('edit');

    // The refresh lands with the new level; the prop wins from here on.
    rerender(row({ pages: grants({ team: 'edit' }) }));
    expect(cell('team')).toHaveValue('edit');
    rerender(row({ pages: grants({ team: 'view' }) }));
    expect(cell('team')).toHaveValue('view');
  });

  it('Discard puts every changed cell back and sends nothing', async () => {
    const user = userEvent.setup();
    render(row());
    await user.selectOptions(cell('team'), 'edit');
    await user.click(screen.getByRole('button', { name: `Discard changes for ${IDENTITY}` }));
    expect(cell('team')).toHaveValue('none');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('relays a refusal verbatim on a single change, does not refresh, and restores the cell', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(409, { error: REFUSED_409 }));
    render(row());

    await user.selectOptions(cell('team'), 'edit');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_409);
    expect(refresh).not.toHaveBeenCalled();
    expect(cell('team')).toHaveValue('none');
  });

  it('on a refusal mid-save, names the page, what was saved before it, and what was not sent', async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(respond(200, { user: {} }))
      .mockResolvedValueOnce(respond(409, { error: REFUSED_409 }));
    render(row());

    await user.selectOptions(cell('team'), 'view');
    await user.selectOptions(cell('estimates'), 'view');
    await user.selectOptions(cell('contracting'), 'view');
    await user.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(`Not saved: Quotations. ${REFUSED_409}`);
    expect(alert).toHaveTextContent('Saved before it: Team.');
    expect(alert).toHaveTextContent('Not sent: Contracting.');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // What did land is redrawn from the server.
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('draws one cell across the grid for an admin, with nothing to set', () => {
    render(row({ admin: true, pages: ALL_EDIT }));
    expect(screen.queryAllByRole('combobox')).toHaveLength(0);
    const all = screen.getByRole('cell', { name: /Admin: edit on every page/ });
    expect(all).toHaveAttribute('colspan', String(PAGES.length));
  });
});

describe('UserActions: admin, revoke, delete', () => {
  stubFetch();

  it('makes an admin only on the second press, sending exactly {sub, admin: true}', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: {} }));
    render(row());

    await user.click(screen.getByRole('button', { name: `Make admin ${IDENTITY}` }));
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: `Confirm making admin ${IDENTITY}` }));

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(bodies()).toEqual([{ sub: SUB, admin: true }]);
  });

  it('renders the server’s 409 on removing the last admin and does NOT refresh the row', async () => {
    // THE LOAD-BEARING TEST. A refused demotion that redraws the table looks
    // exactly like a successful one until the payload arrives.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(409, { error: REFUSED_409 }));
    render(row({ admin: true, pages: ALL_EDIT }));

    await user.click(screen.getByRole('button', { name: `Remove admin from ${IDENTITY}` }));
    expect(screen.getByText(/opens only the pages granted to it one by one/)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: `Confirm removing admin from ${IDENTITY}` }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_409);
    expect(refresh).not.toHaveBeenCalled();
    expect(bodies()).toEqual([{ sub: SUB, admin: false }]);
  });

  it('cancelling the admin change sends nothing', async () => {
    const user = userEvent.setup();
    render(row());
    await user.click(screen.getByRole('button', { name: `Make admin ${IDENTITY}` }));
    await user.click(
      screen.getByRole('button', { name: `Cancel the admin change for ${IDENTITY}` }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: `Make admin ${IDENTITY}` })).toBeInTheDocument();
  });

  it('surfaces the 503 that says nothing was deleted, rather than a retry', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(503, { error: REFUSED_503, reference: 'ABC123' }));
    render(row());

    await user.click(screen.getByRole('button', { name: `Delete ${IDENTITY}` }));
    await user.click(screen.getByRole('button', { name: `Confirm deleting ${IDENTITY}` }));

    expect(await screen.findByRole('alert')).toHaveTextContent(REFUSED_503);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('DELETE');
    expect(JSON.parse(String(init.body))).toEqual({ sub: SUB });
  });

  it('never puts the identifier in the URL', async () => {
    // A URL reaches every proxy's access log, Vercel's request log, the
    // browser's history and the `Referer` of whatever loads next; a body
    // reaches the handler and stops.
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: { sub: SUB } }));
    render(row());

    await user.selectOptions(cell('team'), 'view');
    await user.click(saveButton());
    await user.click(screen.getByRole('button', { name: `Revoke ${IDENTITY}` }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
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
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(bodies()).toEqual([{ sub: SUB, revoked: true }]);
  });

  it('offers Restore, not Revoke, on a row that is already revoked', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(200, { user: { sub: SUB } }));
    render(row({ revoked: true }));
    await user.click(screen.getByRole('button', { name: `Restore ${IDENTITY}` }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(bodies()).toEqual([{ sub: SUB, revoked: false }]);
  });

  it('does not delete on the first click', async () => {
    const user = userEvent.setup();
    render(row());
    await user.click(screen.getByRole('button', { name: `Delete ${IDENTITY}` }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: `Confirm deleting ${IDENTITY}` }),
    ).toBeInTheDocument();
  });

  it('disables admin, revoke and delete on the signed-in administrator’s own row', () => {
    render(row({ admin: true, pages: ALL_EDIT, isSelf: true }));
    expect(screen.getByRole('button', { name: `Remove admin from ${IDENTITY}` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `Revoke ${IDENTITY}` })).toBeDisabled();
    expect(screen.getByRole('button', { name: `Delete ${IDENTITY}` })).toBeDisabled();
  });

  it('says why its own row is disabled in visible text, not only a tooltip', () => {
    const { container } = render(row({ admin: true, pages: ALL_EDIT, isSelf: true }));
    expect(container.textContent ?? '').toContain('You are signed in as this account');
  });

  it('names the identity in every control, because the rows are otherwise identical', async () => {
    const user = userEvent.setup();
    render(row());
    await user.selectOptions(cell('team'), 'view');
    const name = new RegExp(IDENTITY.replace('.', '\\.'));
    for (const control of [...screen.getAllByRole('button'), ...screen.getAllByRole('combobox')]) {
      expect(control).toHaveAccessibleName(name);
    }
  });

  it('marks the controls aria-disabled (not disabled) while a request is in flight', async () => {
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
    expect(cell('team')).toHaveAttribute('aria-disabled', 'true');
    // aria-disabled, not disabled: a disabled control drops focus to <body>.
    expect(cell('team')).not.toBeDisabled();
    // And a change while busy stages nothing.
    await user.selectOptions(cell('team'), 'view');
    expect(screen.queryByRole('button', { name: /^Save / })).toBeNull();

    release(respond(200, { user: { sub: SUB } }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  });

  it('says the answer never arrived when fetch itself rejects, and claims nothing about the change', async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValue(new Error('offline'));
    render(row());
    await user.click(screen.getByRole('button', { name: `Revoke ${IDENTITY}` }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/may or may not have been applied/i);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('prints the status when a refusal carried no sentence at all', async () => {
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
    render(row());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('rewords a 401 rather than showing the fixed refusal sentence', async () => {
    // The one status this component rewords: it runs only inside a panel that
    // already rendered for an admin, so there is nothing left to conceal.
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
    expect(alert).not.toHaveTextContent(/Not signed in\./);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('appends the reference on a 503, so the screenshot ties to the server log', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue(respond(503, { error: REFUSED_503, reference: 'M4K7QZ1' }));
    render(row());
    await user.click(screen.getByRole('button', { name: `Delete ${IDENTITY}` }));
    await user.click(screen.getByRole('button', { name: `Confirm deleting ${IDENTITY}` }));
    expect(await screen.findByRole('alert')).toHaveTextContent('reference M4K7QZ1');
  });

  it('does NOT print a reference that is not shaped like one', async () => {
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
