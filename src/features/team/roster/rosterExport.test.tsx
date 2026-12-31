// The Weekly roster's "Export CSV" button (RQ-0012): present whether or not
// the quarter is staffed, asks the server for the SELECTED quarter, and turns
// the route's answers into the right toast. The route itself is
// app/api/team/roster/export/route.test.ts.

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Team } from '@/features/team';
import {
  EMAILS_OMITTED_TOAST,
  EXPORT_FAILED_TOAST,
  EXPORT_REFUSED_TOAST,
  rosterExportUrl,
} from './rosterExport';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('view=roster'),
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => '/',
}));

const s = () => useStore.getState();
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  s().resetToSeed();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  // jsdom has no object URLs; the click on the hidden link is a no-op there.
  URL.createObjectURL = vi.fn(() => 'blob:roster');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderRoster() {
  return render(
    <ToastProvider>
      <SelectedQuarterProvider>
        <Team />
      </SelectedQuarterProvider>
    </ToastProvider>,
  );
}

const button = () => screen.getByRole('button', { name: /Export CSV/ });

function csvResponse(headers: Record<string, string> = {}): Response {
  return new Response('\uFEFFName;Email;Role\r\n', {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="team-roster-Q3.26-2026-12-22.csv"',
      ...headers,
    },
  });
}

describe('the Export CSV button', () => {
  it('renders on a staffed quarter', () => {
    expect(s().data.resourceQuarters.length).toBeGreaterThan(0);
    renderRoster();
    expect(button()).toBeTruthy();
  });

  it('renders on an empty quarter too', () => {
    useStore.setState((state) => ({ data: { ...state.data, resourceQuarters: [] } }));
    renderRoster();
    expect(screen.getAllByText(/Nobody is staffed in/).length).toBeGreaterThan(0);
    expect(button()).toBeTruthy();
  });

  it('asks the server for the selected quarter', async () => {
    fetchMock.mockResolvedValue(csvResponse());
    renderRoster();
    fireEvent.click(button());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const quarter = s().data.resourceQuarters[0].quarterKey;
    expect(fetchMock.mock.calls[0][0]).toBe(rosterExportUrl(quarter));
    expect(rosterExportUrl(quarter)).toBe(
      `/api/team/roster/export?quarter=${encodeURIComponent(quarter)}`,
    );
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(EMAILS_OMITTED_TOAST)).toBeNull();
  });

  it('says why when the server left the emails out', async () => {
    fetchMock.mockResolvedValue(csvResponse({ 'X-Roster-Emails': 'omitted' }));
    renderRoster();
    fireEvent.click(button());
    expect(await screen.findByText(EMAILS_OMITTED_TOAST)).toBeTruthy();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it('shows the refusal toast on a 403, and saves nothing', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"x"}', { status: 403 }));
    renderRoster();
    fireEvent.click(button());
    expect(await screen.findByText(EXPORT_REFUSED_TOAST)).toBeTruthy();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('shows the failure toast on a 500', async () => {
    fetchMock.mockResolvedValue(new Response('{"error":"x"}', { status: 500 }));
    renderRoster();
    fireEvent.click(button());
    expect(await screen.findByText(EXPORT_FAILED_TOAST)).toBeTruthy();
  });
});
