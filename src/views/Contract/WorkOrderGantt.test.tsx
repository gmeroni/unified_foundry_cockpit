// The Gantt's DOM: rows, the expand/collapse wiring, the archive and the
// undated group. Geometry is pinned in workOrderGanttModel.test.ts.

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Project } from '@/domain/types';
import type { SowLine } from './contractModel';
import { WorkOrderGantt } from './WorkOrderGantt';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const TODAY = '2026-11-25';

function sow(over: Partial<SowLine> & Pick<SowLine, 'code'>): SowLine {
  return {
    projectCount: 0,
    projectNames: [],
    estimate: 0,
    credit: 0,
    override: null,
    effective: 0,
    overridden: false,
    owner: null,
    term: null,
    startDate: null,
    endDate: null,
    closed: false,
    ...over,
  };
}

const project = (over: Partial<Project> & Pick<Project, 'id' | 'name'>): Project =>
  ({
    estimateMonths: ['2026-07'],
    woByQuarter: {},
    archived: false,
    descoped: false,
    ...over,
  }) as Project;

const sows = [
  sow({
    code: 'WO1',
    label: 'Data platform',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    term: 'Jan 2026 – Dec 2026',
    effective: 250000,
    projectCount: 2,
  }),
  sow({ code: 'WO2', startDate: '2027-01-01', term: 'from Jan 2027' }),
  sow({
    code: 'OLD',
    startDate: '2025-01-01',
    endDate: '2025-06-30',
    closed: true,
    term: 'Jan 2025 – Jun 2025',
  }),
  sow({ code: 'NOTERM', label: 'Undated one' }),
];
const projects = [
  project({
    id: 'p1',
    name: 'Alpha',
    estimateMonths: ['2026-07', '2026-10', '2027-01'],
    woByQuarter: { 'Q3.26': 'WO1', 'Q4.26': 'WO1', 'Q1.27': 'WO2' },
  }),
  project({
    id: 'p2',
    name: 'Beta',
    estimateMonths: ['2026-07', '2026-10'],
    woByQuarter: { 'Q3.26': 'WO1' },
  }),
];

const renderIt = () => render(<WorkOrderGantt sows={sows} projects={projects} today={TODAY} />);

describe('WorkOrderGantt', () => {
  it('draws one row per open order and keeps closed ones behind the archive', async () => {
    renderIt();
    expect(
      screen.getByRole('img', {
        name: /^WO1, Data platform\. Jan 2026 – Dec 2026, 12 months\. 2 projects\./,
      }),
    ).toBeTruthy();
    expect(screen.getByRole('img', { name: /^WO2\. from Jan 2027, open-ended\./ })).toBeTruthy();
    expect(screen.queryByRole('img', { name: /^OLD/ })).toBeNull();
    const toggle = screen.getByRole('button', { name: /Archive · 1 closed/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('img', { name: /^OLD\. .*Closed\./ })).toBeTruthy();
    expect(document.getElementById('wg-archive')).toBeTruthy();
  });

  it('puts the contracted value in the accessible name and the tooltip, never on the bar', () => {
    const { container } = renderIt();
    const bar = screen.getByRole('img', { name: /^WO1, Data platform/ });
    expect(bar.getAttribute('aria-label')).toContain('250,000');
    expect(bar.textContent).toBe('');
    expect(container.querySelector('.wg-tip')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('expands a row into one strip per project, wired by aria-controls', async () => {
    renderIt();
    const btn = screen.getByRole('button', { name: /WO1/ });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    const subId = btn.getAttribute('aria-controls')!;
    expect(document.getElementById(subId)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Alpha' })).toBeNull();
    await userEvent.click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const sub = document.getElementById(subId)!;
    const alpha = within(sub).getByRole('link', { name: 'Alpha' });
    expect(alpha.getAttribute('href')).toBe('/demand#project-card-p1');
    expect(within(sub).getByRole('link', { name: 'Beta' })).toBeTruthy();
    // Alpha: two quarters on WO1, one on WO2.
    expect(within(sub).getAllByRole('img', { name: /Q[34]\.26: contracted to WO1$/ })).toHaveLength(
      3,
    );
    expect(
      within(sub).getByRole('img', { name: 'Q1.27: contracted to WO2, another work order' }),
    ).toBeTruthy();
    await userEvent.click(btn);
    expect(screen.queryByRole('link', { name: 'Alpha' })).toBeNull();
  });

  it('expands and collapses every row from the toolbar', async () => {
    renderIt();
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getAllByRole('link', { name: 'Alpha' })).toHaveLength(2); // on WO1 and on WO2
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.queryByRole('link', { name: 'Alpha' })).toBeNull();
  });

  it('lists orders without a start date, with the link to the settings panel', () => {
    renderIt();
    expect(screen.getByText('No term set')).toBeTruthy();
    expect(screen.getByText('NOTERM')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Add dates in Financials settings' }).getAttribute('href'),
    ).toBe('/data#wo');
  });

  it('says so when no order has dates', () => {
    render(<WorkOrderGantt sows={[sow({ code: 'X' })]} projects={[]} today={TODAY} />);
    expect(screen.getByText(/No work order has a start date yet/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add dates in Financials settings' })).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
