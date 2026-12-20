// The DevOps conversion panel drives `deliveryConfig.mdPerSp` through the store:
// an edit commits on blur, a refused draft (empty, zero, negative) says why and
// leaves the stored factor alone, a viewer sees the value as text, and the section
// is the /plans/settings#devops-conversion link target, under its own title.

import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '@/state/store';
import { DevopsConversionPanel } from './DevopsConversionPanel';

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

function commit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  act(() => {
    fireEvent.blur(input);
  });
}

describe('DevOps conversion panel', () => {
  it('is the #devops-conversion section and starts at one man-day per story point', () => {
    const { container } = render(<DevopsConversionPanel />);
    expect(container.querySelector('section#devops-conversion')).toBeTruthy();
    expect((screen.getByLabelText('1 story point =') as HTMLInputElement).value).toBe('1');
    expect(screen.getByText(/DevOps Effort is in story points/)).toBeTruthy();
  });

  it('names itself and draws no number, being no longer one of the Financials settings panels', () => {
    const { container } = render(<DevopsConversionPanel />);
    expect(screen.getByRole('heading', { level: 2, name: 'DevOps conversion' })).toBeTruthy();
    expect(container.querySelector('.dpanel__n')).toBeNull();
    expect(screen.getByText(/Delivery Monitor converts it/)).toBeTruthy();
  });

  it('commits a new factor on blur', () => {
    render(<DevopsConversionPanel />);
    commit(screen.getByLabelText('1 story point ='), '0.8');
    expect(s().data.deliveryConfig.mdPerSp).toBe(0.8);
  });

  it('refuses empty, zero and negative with a reason, and keeps the stored factor', () => {
    render(<DevopsConversionPanel />);
    const input = screen.getByLabelText('1 story point =');
    for (const bad of ['', '0', '-2']) {
      commit(input, bad);
      expect(s().data.deliveryConfig.mdPerSp).toBe(1);
    }
    expect(screen.getByText(/Nothing was saved\./)).toBeTruthy();
  });

  it('shows a viewer the value as text, with no input', () => {
    s().setMdPerSp(0.5);
    const { container } = render(<DevopsConversionPanel canEdit={false} />);
    expect(container.querySelector('input')).toBeNull();
    expect(screen.getByText('0.5 man-days')).toBeTruthy();
  });
});
