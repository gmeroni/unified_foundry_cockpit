// The grid's header names every column by its page, so the two settings pages
// cannot read as the same column. The old grid called both "Settings" and relied
// on a workspace row above to say which was which; this asserts the names that
// replaced it, and that the bands carry each workspace's page count.

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GridHead } from './grid-head';
import { workspaceOf } from './workspace-of';

function head() {
  return render(
    <table>
      <GridHead />
    </table>,
  );
}

describe('GridHead: column names', () => {
  it('reads both settings columns as their full page names, not two "Settings"', () => {
    head();
    expect(
      screen.getByRole('columnheader', { name: 'Financials settings', exact: true }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Planning settings', exact: true }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Settings', exact: true })).toBeNull();
  });

  it('names the page columns by PAGE_LABEL, so Quotations is the estimates page', () => {
    head();
    expect(
      screen.getByRole('columnheader', { name: 'Quotations', exact: true }),
    ).toBeInTheDocument();
  });
});

describe('GridHead: workspace bands', () => {
  it('labels each band with its workspace and page count', () => {
    head();
    expect(
      screen.getByRole('columnheader', { name: 'Financials · 5 pages', exact: true }),
    ).toHaveAttribute('colspan', '5');
    expect(
      screen.getByRole('columnheader', { name: 'Planning · 3 pages', exact: true }),
    ).toHaveAttribute('colspan', '3');
  });

  it('places each page under its own workspace', () => {
    expect(workspaceOf('financials_settings')).toBe('financials');
    expect(workspaceOf('team')).toBe('financials');
    expect(workspaceOf('planning_settings')).toBe('planning');
    expect(workspaceOf('delivery_monitor')).toBe('planning');
  });
});
