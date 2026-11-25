// The registry's owner and term fields: visible labels, commit on blur, and an
// end before the start refused with a message and NOT committed.

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { useStore } from '@/state/store';
import { SowRegistryPanel } from './SowRegistryPanel';
import type { DataModel, SowRowModel } from './dataModel';

const s = () => useStore.getState();

function row(code: string): SowRowModel {
  const w = s().data.sows.find((x) => x.code === code)!;
  return {
    code,
    label: w.label,
    owner: w.owner ?? undefined,
    startDate: w.startDate ?? undefined,
    endDate: w.endDate ?? undefined,
    position: 1,
    projects: 0,
    assignments: 0,
    removalBlockedBy: undefined,
  };
}

function renderPanel(code: string) {
  const model = {
    sows: [row(code)],
    sowCount: 1,
    contractedProjects: 0,
    sowFootnote: null,
  } as unknown as DataModel;
  return render(
    <ToastProvider>
      <SowRegistryPanel model={model} />
    </ToastProvider>,
  );
}

function commit(input: HTMLElement, value: string) {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

beforeEach(() => {
  s().resetToSeed();
  const code = s().data.sows[0]!.code;
  s().updateSow(code, { owner: null, startDate: '2026-03-01', endDate: '2026-06-30' });
});

describe('Work Order registry — owner and term', () => {
  it('labels each field visibly and commits on blur', () => {
    const code = s().data.sows[0]!.code;
    renderPanel(code);
    expect(screen.getByText('Owner')).toBeTruthy();
    expect(screen.getByText('Start')).toBeTruthy();
    expect(screen.getByText('End')).toBeTruthy();

    const owner = screen.getByLabelText(`Owner of ${code}`);
    expect(owner.getAttribute('autocomplete')).toBe('off');
    commit(owner, '  Noor Halvorsen ');
    expect(s().data.sows[0]!.owner).toBe('Noor Halvorsen');

    commit(screen.getByLabelText(`End of the ${code} term`), '2026-12-31');
    expect(s().data.sows[0]!.endDate).toBe('2026-12-31');
  });

  it('refuses an end before the start, says so, and saves nothing', () => {
    const code = s().data.sows[0]!.code;
    renderPanel(code);
    const before = s().data;
    const end = screen.getByLabelText(`End of the ${code} term`) as HTMLInputElement;
    commit(end, '2026-02-01');

    expect(s().data).toBe(before);
    expect(screen.getByRole('alert').textContent).toMatch(/before the start date/);
    expect(end.value).toBe('2026-06-30');
    expect(end.getAttribute('aria-invalid')).toBe('true');
  });

  it('clears a date when the field is emptied', () => {
    const code = s().data.sows[0]!.code;
    renderPanel(code);
    commit(screen.getByLabelText(`Start of the ${code} term`), '');
    expect('startDate' in s().data.sows[0]!).toBe(false);
  });
});
