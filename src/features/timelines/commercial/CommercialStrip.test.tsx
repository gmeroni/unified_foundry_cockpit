// The commercial strip over a real board store and a stubbed fetch: nothing on
// 403, nothing without cockpit access, the headline and figures when it loads.

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TlCommercial } from '@/domain/timelines';
import { BoardProvider } from '@/features/timelines/state';
import { WRITE, leaf, loadedStore, row } from '@/features/timelines/state/testkit';
import { CommercialStrip } from './CommercialStrip';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const payload = (burn: TlCommercial['burn']): TlCommercial => ({
  quotations: [
    {
      id: 'q1',
      name: 'Harbour Intake',
      archived: false,
      descoped: false,
      woCurrentQuarter: 'WO06',
      quotedMd: 120,
      linkedBoardIds: ['b1'],
      quotedEur: null,
      woByQuarter: { 'Q1.26': 'WO06' },
      missing: false,
    },
  ],
  group: { nameKeys: [], otherBoardIds: [], otherProjectIds: [] },
  burn,
  plan: {
    plannedMd: 134,
    earnedMd: 61,
    missingEstimates: 0,
    boardPlannedMd: null,
    leftMd: null,
    overMd: null,
  },
  devops: {},
});

const lateBurn: NonNullable<TlCommercial['burn']> = {
  asOf: '2026-03-04',
  quotedMd: 120,
  backlogMd: 104,
  burnedMd: 58,
  inFlightMd: 0,
  headroomMd: 16,
  rateMdPerWeek: 6.5,
  rateSource: 'closed-dates',
  remainingMd: 46,
  forecastFinish: '2027-03-12',
  planEnd: '2027-02-19',
  slipWeeks: 3,
  actual: [{ week: '2026-03-02', md: 10 }],
  planned: [{ week: '2026-03-02', md: 12 }],
  plannedToDateMd: 12,
};

const respond = (status: number, body?: unknown) =>
  vi.fn(async () => new Response(body === undefined ? '' : JSON.stringify(body), { status }));

async function mount(cockpit = true, onLink?: () => void, canLink = true) {
  const h = await loadedStore(
    [row({ id: 'g', level: 1, num: 1 }), leaf('a', 'g', 0, 4, { num: 2 })],
    [],
    {},
    { access: { ...WRITE, cockpit } },
  );
  return render(
    <BoardProvider boardId="b1" store={h.store} sync={false}>
      <CommercialStrip boardId="b1" canLink={canLink} onLink={onLink} />
    </BoardProvider>,
  );
}

describe('CommercialStrip', () => {
  it('renders nothing on 403', async () => {
    const fetchMock = respond(403);
    vi.stubGlobal('fetch', fetchMock);
    const { container } = await mount();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe(
      '/api/timelines/boards/b1/commercial',
    );
  });

  it('renders nothing on 404', async () => {
    const fetchMock = respond(404, { error: 'Board not found.' });
    vi.stubGlobal('fetch', fetchMock);
    const { container } = await mount();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('makes no request for a reader without cockpit access', async () => {
    const fetchMock = respond(200, payload(lateBurn));
    vi.stubGlobal('fetch', fetchMock);
    const { container } = await mount(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the late headline, the five labelled figures and the chips', async () => {
    vi.stubGlobal('fetch', respond(200, payload(lateBurn)));
    await mount();
    expect(await screen.findByText(/Forecast finish 12\/03\/27 · /)).toBeInTheDocument();
    expect(screen.getByText('3 weeks late')).toHaveClass('tl-late');
    for (const label of ['Quoted', 'Planned', 'Earned', 'Burned', 'Burn rate']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('6.5 MD/week', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Harbour Intake · WO06')).toBeInTheDocument();
  });

  it('says no DevOps extract when there is no burn, with dashes for burned and rate', async () => {
    vi.stubGlobal('fetch', respond(200, payload(null)));
    await mount();
    expect(await screen.findByText('No DevOps extract imported yet')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('0 MD')).toBeNull();
  });

  it('offers to link a quotation when there are none, and opens the panel from Burn-up', async () => {
    const link = vi.fn();
    vi.stubGlobal('fetch', respond(200, { ...payload(null), quotations: [] }));
    await mount(true, link);
    fireEvent.click(await screen.findByRole('button', { name: 'Link a quotation' }));
    expect(link).toHaveBeenCalled();

    cleanup();
    vi.stubGlobal('fetch', respond(200, payload(lateBurn)));
    await mount(true);
    fireEvent.click(await screen.findByRole('button', { name: 'Burn-up' }));
    const dialog = await screen.findByRole('dialog', { name: 'Burn-up' });
    expect(dialog).toHaveTextContent('Linked quotations');
    expect(dialog).toHaveTextContent('Q1 26 WO06');
  });
});
