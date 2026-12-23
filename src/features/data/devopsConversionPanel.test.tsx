// The DevOps conversion panel drives `deliveryConfig.mdPerSp` through Delivery
// Monitor's feed (A3): an edit commits on blur and is POSTed as one `config.set`
// op, a refused draft (empty, zero, negative) says why and sends nothing, a viewer
// sees the value as text, the panel says it is reading until the feed answers, and
// the section is the /plans/settings#devops-conversion link target, under its own
// title.

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonitorFeed } from '@/domain/monitor';
import { MonitorFeedProvider } from '@/state/monitorFeed';
import { DevopsConversionPanel } from './DevopsConversionPanel';

const feed = (mdPerSp = 1): MonitorFeed => ({
  projects: [],
  projectNames: [],
  planLinks: [],
  tagRules: [],
  deliveryConfig: { mdPerSp },
  burnArchive: [],
});

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPanel(initial: MonitorFeed | null = feed(), canEdit = true) {
  return render(
    <MonitorFeedProvider initial={initial}>
      <DevopsConversionPanel canEdit={canEdit} />
    </MonitorFeedProvider>,
  );
}

function commit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  act(() => {
    fireEvent.blur(input);
  });
}

const posted = () =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)) as unknown);

describe('DevOps conversion panel', () => {
  it('is the #devops-conversion section and starts at one man-day per story point', () => {
    const { container } = renderPanel();
    expect(container.querySelector('section#devops-conversion')).toBeTruthy();
    expect((screen.getByLabelText('1 story point =') as HTMLInputElement).value).toBe('1');
    expect(screen.getByText(/DevOps Effort is in story points/)).toBeTruthy();
  });

  it('names itself and draws no number, being no longer one of the Financials settings panels', () => {
    const { container } = renderPanel();
    expect(screen.getByRole('heading', { level: 2, name: 'DevOps conversion' })).toBeTruthy();
    expect(container.querySelector('.dpanel__n')).toBeNull();
    expect(screen.getByText(/Delivery Monitor converts it/)).toBeTruthy();
  });

  it('commits a new factor on blur as one config.set op, shown before the answer', async () => {
    fetchMock.mockResolvedValue(Response.json(feed(0.8)));
    renderPanel();
    const input = screen.getByLabelText('1 story point =') as HTMLInputElement;
    commit(input, '0.8');
    expect(input.value).toBe('0.8');
    await waitFor(() => expect(posted()).toEqual([{ op: 'config.set', mdPerSp: 0.8 }]));
  });

  it('refuses empty, zero and negative with a reason, and sends nothing', () => {
    renderPanel();
    const input = screen.getByLabelText('1 story point =');
    for (const bad of ['', '0', '-2']) commit(input, bad);
    expect(screen.getByText(/Nothing was saved\./)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows a viewer the value as text, with no input', () => {
    const { container } = renderPanel(feed(0.5), false);
    expect(container.querySelector('input')).toBeNull();
    expect(screen.getByText('0.5 man-days')).toBeTruthy();
  });

  it('says it is reading until the feed answers, then offers the box', async () => {
    fetchMock.mockResolvedValue(Response.json(feed(2)));
    renderPanel(null);
    expect(screen.getByRole('status').textContent).toMatch(/Reading the conversion factor/);
    expect(screen.queryByLabelText('1 story point =')).toBeNull();
    await waitFor(() =>
      expect((screen.getByLabelText('1 story point =') as HTMLInputElement).value).toBe('2'),
    );
  });

  it('says why when the feed cannot be read, with a retry', async () => {
    fetchMock.mockResolvedValue(Response.json({ error: 'nope' }, { status: 500 }));
    renderPanel(null);
    expect(await screen.findByText('The conversion factor could not be read.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
