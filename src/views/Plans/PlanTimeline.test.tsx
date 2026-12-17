import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanProject, PlanTask } from '@/domain/plan';
import type { PlansModel } from './plansModel';
import { PlanTimeline } from './PlanTimeline';

let n = 0;
function task(over: Partial<PlanTask>): PlanTask {
  n += 1;
  return {
    id: `t${n}`,
    level: 2,
    name: `Task ${n}`,
    owner: '',
    start: null,
    end: null,
    status: 'not-started',
    pct: 0,
    leaf: true,
    deps: [],
    ...over,
  };
}

const plan: PlanProject = {
  id: 'p1',
  name: 'Harbour',
  lead: '',
  closed: false,
  tasks: [
    task({
      id: 'ph',
      level: 1,
      name: 'Build',
      leaf: false,
      start: '2026-10-05',
      end: '2027-03-12',
    }),
    task({
      id: 'a',
      name: 'Ingest feeds',
      start: '2026-10-05',
      end: '2026-11-13',
      status: 'done',
      pct: 100,
    }),
    task({
      id: 'b',
      name: 'Region mapping',
      start: '2026-11-16',
      end: '2026-12-11',
      status: 'in-progress',
      pct: 60,
    }),
    task({
      id: 'c',
      name: 'Dashboards',
      start: '2026-12-14',
      end: '2027-03-12',
      status: 'on-hold',
    }),
    task({ id: 'd', name: 'Handover notes' }),
  ],
};
const other: PlanProject = { ...plan, id: 'p2', name: 'Lumen', tasks: [] };

const model = (plans: PlanProject[]) => ({ plans }) as unknown as PlansModel;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 17, 12));
});
afterEach(() => vi.useRealTimers());

describe('PlanTimeline', () => {
  it('says a plan export is needed when none is imported', () => {
    render(<PlanTimeline model={model([])} selectedPlanId={null} onSelectPlan={() => {}} />);
    expect(screen.getByRole('status').textContent).toMatch(/needs a plan export.*Import/);
  });

  it('draws one labelled bar per dated task and none for an undated one', () => {
    const { container } = render(
      <PlanTimeline model={model([plan, other])} selectedPlanId="p1" onSelectPlan={() => {}} />,
    );
    const bars = container.querySelectorAll('[data-pt="bar"]');
    expect(bars).toHaveLength(4);
    expect(
      screen.getByRole('img', {
        name: /^Region mapping\. 16 Nov 2026 to 11 Dec 2026\. In progress 60%\. Late/,
      }),
    ).toBeInTheDocument();
    const undated = screen.getByRole('group', { name: 'Handover notes' });
    expect(within(undated).getByText(/No dates/)).toBeInTheDocument();
    expect(undated.querySelector('[data-pt="bar"]')).toBeNull();
    expect(container.querySelectorAll('.pt-late').length).toBeGreaterThanOrEqual(1);
    expect(container.querySelector('[data-pt="mark-today"]')).not.toBeNull();
  });

  it('tags only the overdue leaf as Late, with the word', () => {
    const { container } = render(
      <PlanTimeline model={model([plan])} selectedPlanId="p1" onSelectPlan={() => {}} />,
    );
    const late = container.querySelectorAll('[data-pt="grid"] .pt-late');
    expect(late).toHaveLength(1);
    expect(late[0].textContent).toBe('Late');
    expect(late[0].parentElement?.textContent).toMatch(/ Late$/);
  });

  it('collapses a phase and hides done tasks', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <PlanTimeline model={model([plan])} selectedPlanId="p1" onSelectPlan={() => {}} />,
    );
    await user.click(screen.getByRole('switch', { name: 'Hide done' }));
    expect(screen.queryByRole('group', { name: 'Ingest feeds' })).toBeNull();
    const phase = screen.getByRole('button', { name: /Build/ });
    expect(phase).toHaveAttribute('aria-expanded', 'true');
    await user.click(phase);
    expect(phase).toHaveAttribute('aria-expanded', 'false');
    expect(container.querySelectorAll('[data-pt="row"]')).toHaveLength(1);
  });

  it('reports a plan change through the picker', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <PlanTimeline model={model([plan, other])} selectedPlanId="p1" onSelectPlan={onSelect} />,
    );
    await user.selectOptions(screen.getByRole('combobox', { name: 'Plan' }), 'p2');
    expect(onSelect).toHaveBeenCalledWith('p2');
  });
});
