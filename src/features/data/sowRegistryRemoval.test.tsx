// The registry cannot produce a snapshot Postgres refuses: a Work Order a
// project still names cannot be removed, and a code already registered cannot
// be added again. Either one used to make every save 400 until it was undone.

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { useStore } from '@/state/store';
import { SowRegistryPanel } from './SowRegistryPanel';
import { buildDataModel } from './dataModel';

const s = () => useStore.getState();

function renderPanel() {
  const d = s().data;
  const model = buildDataModel({
    skills: d.skillProfiles,
    resources: d.resources,
    estimateRows: d.estimateRows,
    projects: d.projects,
    sows: d.sows,
    projectNames: d.projectNames,
    rateConfig: d.rateConfig,
    businessDayOverrides: d.businessDayOverrides,
    months: d.estimateMonths,
    cost: { baselineValue: 0, flexValue: 0 },
  });
  return render(
    <ToastProvider>
      <SowRegistryPanel model={model} />
    </ToastProvider>,
  );
}

beforeEach(() => {
  s().resetToSeed();
});

describe('Work Order registry — removal and add', () => {
  it('disables Remove for a Work Order an ARCHIVED project still names, and says who', () => {
    s().addSow('WO-HIDDEN');
    const project = s().data.projects[0]!;
    s().setProjectQuarterWO(project.id, 'Q3.26', 'WO-HIDDEN');
    s().updateProject(project.id, { archived: true });
    renderPanel();

    const remove = screen.getByRole('button', { name: /^Remove WO-HIDDEN — unavailable/ });
    expect((remove as HTMLButtonElement).disabled).toBe(true);
    expect(remove.getAttribute('title')).toBe(`still used by ${project.name} (archived; Q3.26)`);
  });

  it('confirms and removes a Work Order nothing names', () => {
    s().addSow('WO-FREE');
    renderPanel();

    fireEvent.click(screen.getByRole('button', { name: 'Remove WO-FREE from the registry' }));
    expect(screen.getByText(/No project names WO-FREE/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(s().data.sows.some((w) => w.code === 'WO-FREE')).toBe(false);
  });

  it('refuses a code already in the registry before it reaches the store', () => {
    const existing = s().data.sows[0]!.code;
    const count = s().data.sows.length;
    renderPanel();

    fireEvent.change(screen.getByLabelText('New code'), { target: { value: ` ${existing} ` } });
    // Said on leaving the box, not per keystroke.
    expect(screen.queryByText(`${existing} is already in the registry.`)).toBeNull();
    fireEvent.blur(screen.getByLabelText('New code'));
    expect(screen.getByText(`${existing} is already in the registry.`)).toBeTruthy();
    const add = screen.getByRole('button', { name: 'Add Work Order' });
    expect(add.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(add);
    expect(s().data.sows).toHaveLength(count);
  });
});
