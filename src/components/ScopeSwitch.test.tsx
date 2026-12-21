// The scope switch: spoken label, step buttons that name where they go, and
// ends that refuse rather than wrap.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ScopeSwitch } from './ScopeSwitch';
import { quarterLabel } from './quarterLabel';

const OPTIONS = ['Q1.26', 'Q2.26', 'Q3.26', 'Q4.26'];

function setup(value: string) {
  const onChange = vi.fn();
  render(<ScopeSwitch value={value} options={OPTIONS} onChange={onChange} />);
  return { onChange, user: userEvent.setup() };
}

describe('ScopeSwitch', () => {
  it('says "Q3 2026" and never the storage key', () => {
    setup('Q3.26');
    const label = screen.getByRole('button', { name: 'Quarter: Q3 2026' });
    expect(label).toHaveTextContent('Q3 2026');
    expect(label).not.toHaveTextContent('Q3.26');
    expect(quarterLabel('Q3.26')).toBe('Q3 2026');
  });

  it('names the quarter each step goes to', () => {
    setup('Q3.26');
    expect(screen.getByRole('button', { name: 'Previous quarter, Q2 2026' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next quarter, Q4 2026' })).toBeEnabled();
  });

  it('steps by one quarter, reporting the storage key', async () => {
    const { onChange, user } = setup('Q3.26');
    await user.click(screen.getByRole('button', { name: /^Next quarter/ }));
    expect(onChange).toHaveBeenLastCalledWith('Q4.26');
    await user.click(screen.getByRole('button', { name: /^Previous quarter/ }));
    expect(onChange).toHaveBeenLastCalledWith('Q2.26');
  });

  it('disables the step that would run off either end', () => {
    const { unmount } = render(
      <ScopeSwitch value="Q1.26" options={OPTIONS} onChange={() => {}} />,
    );
    expect(screen.getByRole('button', { name: 'Previous quarter' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Next quarter/ })).toBeEnabled();
    unmount();
    render(<ScopeSwitch value="Q4.26" options={OPTIONS} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Next quarter' })).toBeDisabled();
  });

  it('opens the grid from the label and chooses through it', async () => {
    const { onChange, user } = setup('Q3.26');
    await user.click(screen.getByRole('button', { name: /^Quarter: / }));
    await user.click(screen.getByRole('option', { name: 'Q1.26' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('Q1.26');
  });
});
