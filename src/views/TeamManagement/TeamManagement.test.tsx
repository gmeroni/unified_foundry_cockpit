import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TeamManagement from './index';
import { PeriodProvider } from '../../components/PeriodProvider';
import { useStore } from '../../state/store';
import {
  quarterKeyOf,
  weeksInQuarter,
} from '../../engine';

function renderView() {
  return render(
    <PeriodProvider>
      <TeamManagement />
    </PeriodProvider>,
  );
}

/** Today's 'YYYY-MM' (UTC), matching the view's quarter fallback. */
function currentMonthKey(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function defaultWeeks() {
  const { fiscalConfig } = useStore.getState().data;
  const quarter = quarterKeyOf(currentMonthKey(), fiscalConfig);
  return weeksInQuarter(quarter, fiscalConfig);
}

async function addResourceViaModal(name: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Add resource' }));
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByPlaceholderText(/jordan lee/i), name);
  await user.click(within(dialog).getByRole('button', { name: 'Add resource' }));
}

describe('TeamManagement', () => {
  beforeEach(() => {
    useStore.getState().resetToSeed();
  });

  it('renders the empty state when there are no resources', () => {
    renderView();
    expect(screen.getByText(/no resources yet/i)).toBeInTheDocument();
    expect(useStore.getState().data.resources).toHaveLength(0);
  });

  it('adds a resource through the modal — it appears and lands in the store', async () => {
    renderView();
    await addResourceViaModal('Jordan Lee');

    // Appears in the roster panel and as the grid row header.
    expect(screen.getAllByText('Jordan Lee').length).toBeGreaterThanOrEqual(1);
    const stored = useStore.getState().data.resources;
    expect(stored).toHaveLength(1);
    expect(stored[0].name).toBe('Jordan Lee');
    expect(stored[0].active).toBe(true);
  });

  it('editing a week cell to 50 calls setAllocation and the store reflects pct 50', async () => {
    const user = userEvent.setup();
    renderView();
    await addResourceViaModal('Jordan Lee');

    const resourceId = useStore.getState().data.resources[0].id;
    const firstWeek = defaultWeeks()[0].weekKey;

    const cell = document.querySelector<HTMLElement>(
      `[data-row="${resourceId}"][data-col="${firstWeek}"]`,
    )!;
    expect(cell).toBeTruthy();

    const input = within(cell).getByRole('textbox');
    await user.clear(input);
    await user.type(input, '50');
    await user.tab(); // commit on blur

    const alloc = useStore
      .getState()
      .data.allocations.find(
        (a) => a.resourceId === resourceId && a.weekKey === firstWeek,
      );
    expect(alloc?.pct).toBe(50);
  });

  it('the Avg column reflects entered allocations', async () => {
    const user = userEvent.setup();
    renderView();
    await addResourceViaModal('Jordan Lee');

    const resourceId = useStore.getState().data.resources[0].id;
    const weeks = defaultWeeks();
    const firstWeek = weeks[0].weekKey;

    const cell = document.querySelector<HTMLElement>(
      `[data-row="${resourceId}"][data-col="${firstWeek}"]`,
    )!;
    const input = within(cell).getByRole('textbox');
    await user.clear(input);
    await user.type(input, '50');
    await user.tab();

    // One week at 50, the rest at 0 => average = 50 / weekCount, rounded.
    const expected = `${Math.round(50 / weeks.length)}%`;
    const avgCell = document.querySelector<HTMLElement>(
      `[data-row="${resourceId}"][data-col="__avg"]`,
    )!;
    expect(avgCell.textContent).toBe(expected);
  });
});
