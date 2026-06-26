import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App';
import { NAV_ITEMS, APP_NAME } from './components/AppShell';

describe('App shell & routing', () => {
  it('shows the visible app name', () => {
    render(<App />);
    expect(screen.getByText(APP_NAME)).toBeInTheDocument();
  });

  it('renders all 6 nav items', () => {
    render(<App />);
    const nav = screen.getByRole('navigation', { name: /primary/i });
    for (const item of NAV_ITEMS) {
      expect(
        screen.getByRole('link', { name: item.label }),
      ).toBeInTheDocument();
    }
    expect(NAV_ITEMS).toHaveLength(6);
    expect(nav).toBeInTheDocument();
  });

  it('defaults to the Team Management view', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Team Management' }),
    ).toBeInTheDocument();
  });

  it('routes to each view when its nav item is clicked', async () => {
    const user = userEvent.setup();
    render(<App />);

    const expectations: Array<{ label: string; heading: RegExp }> = [
      { label: 'Project Estimation', heading: /^Project Estimation$/ },
      { label: 'Cross-Reference', heading: /^Cross-Reference$/ },
      { label: 'Projects & SOW', heading: /^Projects & SOW$/ },
      { label: 'Quarter Financials', heading: /^Quarter Financials$/ },
      { label: 'Admin', heading: /^Admin$/ },
      { label: 'Team Management', heading: /^Team Management$/ },
    ];

    for (const { label, heading } of expectations) {
      await user.click(screen.getByRole('link', { name: label }));
      expect(
        screen.getByRole('heading', { level: 2, name: heading }),
      ).toBeInTheDocument();
    }
  });

  it('highlights the active nav link', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('link', { name: 'Admin' }));
    expect(screen.getByRole('link', { name: 'Admin' })).toHaveClass(
      'is-active',
    );
  });
});
