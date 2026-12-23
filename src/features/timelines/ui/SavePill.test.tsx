// The save pill's six states (design.md §6.13) and the splitter's keyboard.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SavePill } from './SavePill';
import { Splitter } from './Splitter';

const saved = { state: 'saved' as const, pending: 0, lastSavedAt: '2026-03-04T10:00:00.000Z' };

describe('SavePill', () => {
  it('saved: text and a time title, no button', () => {
    render(<SavePill save={saved} onRetry={() => {}} />);
    expect(screen.getByText('All changes saved')).toBeInTheDocument();
    expect(screen.getByText('All changes saved').closest('.tl-save')).toHaveAttribute(
      'title',
      expect.stringMatching(/^Saved at \d\d:\d\d$/),
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('saving', () => {
    render(<SavePill save={{ ...saved, state: 'saving' }} onRetry={() => {}} />);
    expect(screen.getByText('Saving\u2026')).toBeInTheDocument();
  });

  it('offline counts the waiting changes', () => {
    render(<SavePill save={{ ...saved, state: 'offline', pending: 3 }} onRetry={() => {}} />);
    expect(screen.getByText('Offline: 3 changes waiting')).toBeInTheDocument();
  });

  it('error carries a Retry now button that calls back', async () => {
    const onRetry = vi.fn();
    render(<SavePill save={{ ...saved, state: 'error' }} onRetry={onRetry} />);
    expect(screen.getByText('Not saved: retrying')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry now' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('signed out shows a Sign in link that opens a new tab', () => {
    render(<SavePill save={saved} signedOut onRetry={() => {}} />);
    expect(screen.getByText('Not saved: sign in')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Sign in' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('a reader gets the View only chip instead of the pill', () => {
    render(<SavePill save={saved} readOnly onRetry={() => {}} />);
    expect(screen.getByText('View only')).toBeInTheDocument();
    expect(screen.queryByText('All changes saved')).not.toBeInTheDocument();
  });
});

describe('Splitter', () => {
  it('is a focusable vertical separator with its value, limits and name', () => {
    render(<Splitter value={536} min={160} max={640} fallback={536} onChange={() => {}} />);
    const s = screen.getByRole('separator', { name: 'Resize the table' });
    expect(s).toHaveAttribute('aria-orientation', 'vertical');
    expect(s).toHaveAttribute('aria-valuenow', '536');
    expect(s).toHaveAttribute('aria-valuemin', '160');
    expect(s).toHaveAttribute('aria-valuemax', '640');
    expect(s).toHaveAttribute('tabindex', '0');
  });

  it('arrow keys, Home, End and Enter change the width', async () => {
    const onChange = vi.fn();
    render(<Splitter value={400} min={160} max={640} fallback={536} onChange={onChange} />);
    screen.getByRole('separator').focus();
    await userEvent.keyboard('{ArrowRight}{Shift>}{ArrowLeft}{/Shift}{Home}{End}{Enter}');
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([416, 336, 160, 640, 536]);
  });

  it('a double-click resets to the default', async () => {
    const onChange = vi.fn();
    render(<Splitter value={300} min={160} max={640} fallback={536} onChange={onChange} />);
    await userEvent.dblClick(screen.getByRole('separator'));
    expect(onChange).toHaveBeenCalledWith(536);
  });
});
