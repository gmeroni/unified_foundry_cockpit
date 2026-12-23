// The project-name panel drives the masterdata through the store and reports
// what it did: a rename carries the projects with it and says how many, a
// duplicate is refused before the press, a removal says how many projects turn
// off-list, and "Add all" seeds the list from the names in use.

import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { useStore } from '@/state/store';
import { ProjectNamesPanel } from './ProjectNamesPanel';
import { buildDataModel, dataModelInputFromState } from './dataModel';

const s = () => useStore.getState();

function renderPanel() {
  const model = buildDataModel(
    dataModelInputFromState(s().data, { baselineValue: 0, flexValue: 0 }),
  );
  return render(
    <ToastProvider>
      <ProjectNamesPanel model={model} />
    </ToastProvider>,
  );
}

beforeEach(() => {
  s().resetToSeed();
});

describe('Project names panel', () => {
  it('lists the seed names with their project counts, and the one off the list', () => {
    renderPanel();
    expect(screen.getByLabelText('Standard project name Atlas Consolidation')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Off the list' })).toBeTruthy();
    expect(screen.getByText('Harbour Onboarding')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add all 1' })).toBeTruthy();
  });

  it('renames a standard name and every project using it, and says how many', () => {
    renderPanel();
    const input = screen.getByLabelText('Standard project name Beacon Rollout');
    fireEvent.change(input, { target: { value: 'Beacon Platform' } });
    act(() => {
      fireEvent.blur(input);
    });
    expect(s().data.projects.some((p) => p.name === 'Beacon Platform')).toBe(true);
    expect(
      screen.getByText(/Renamed to “Beacon Platform”, and one project with it\./),
    ).toBeTruthy();
  });

  it('refuses a rename onto another standard name ignoring case, and keeps the old one', () => {
    renderPanel();
    const input = screen.getByLabelText('Standard project name Beacon Rollout');
    fireEvent.change(input, { target: { value: 'cinder MIGRATION' } });
    fireEvent.blur(input);
    expect(screen.getByText(/“Cinder Migration” is already on the list\./)).toBeTruthy();
    expect(s().data.projectNames.some((n) => n.name === 'Beacon Rollout')).toBe(true);
  });

  it('refuses a duplicate in the add field before it reaches the store', () => {
    const count = s().data.projectNames.length;
    renderPanel();
    const field = screen.getByLabelText('Add a name');
    fireEvent.change(field, { target: { value: ' atlas  consolidation ' } });
    fireEvent.blur(field);
    expect(screen.getByText(/“Atlas Consolidation” is already on the list\./)).toBeTruthy();
    const add = screen.getByRole('button', { name: 'Add name' });
    expect(add.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(add);
    expect(s().data.projectNames).toHaveLength(count);
  });

  it('says how many projects a removal turns off-list, then removes only the name', () => {
    renderPanel();
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove Delta Reporting from the standard names' }),
    );
    expect(screen.getByText(/One project is called “Delta Reporting”/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(s().data.projectNames.some((n) => n.name === 'Delta Reporting')).toBe(false);
    expect(s().data.projects.some((p) => p.name === 'Delta Reporting')).toBe(true);
  });

  it('seeds an EMPTY list from the names in use with "Add all"', () => {
    for (const n of s().data.projectNames) s().removeProjectName(n.id);
    renderPanel();
    expect(screen.getByRole('heading', { name: 'Names in use' })).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Add all 8' }));
    });
    expect(s().data.projectNames).toHaveLength(8);
  });
});
