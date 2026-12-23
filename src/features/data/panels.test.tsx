// Every panel on /data collapses: closed on a first visit, remembered, opened by a
// link. And Business days is a strip of months plus ONE editor, not a form each.

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/components/ui';
import { useMemo } from 'react';
import { useStore } from '@/state/store';
import { useData } from '@/state/hooks';
import { Data } from './index';
import { BusinessDaysPanel } from './BusinessDaysPanel';
import { PANELS_STORAGE_KEY, parseOpen } from './panelContext';
import { PanelsProvider } from './panelState';
import { PANELS, buildDataModel, dataModelInputFromState } from './dataModel';

const s = () => useStore.getState();

function renderData() {
  return render(
    <ToastProvider>
      <Data />
    </ToastProvider>,
  );
}

const toggle = (title: string) => screen.getByRole('button', { name: title });

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  s().resetToSeed();
});

describe('collapsible panels', () => {
  it('opens nothing on a first visit, and a summary stands in for each body', () => {
    renderData();
    for (const p of PANELS) {
      expect(toggle(p.title).getAttribute('aria-expanded')).toBe('false');
    }
    const model = buildDataModel(
      dataModelInputFromState(s().data, { baselineValue: 0, flexValue: 0 }),
    );
    expect(screen.getByText(model.summaries.days)).toBeTruthy();
    expect(screen.queryByLabelText(/Business days for/)).toBeNull();
  });

  it('keeps the Work Order registry heading, named exactly, open or closed', () => {
    renderData();
    expect(screen.getByRole('heading', { name: 'Work Order registry' })).toBeTruthy();
    fireEvent.click(toggle('Work Order registry'));
    expect(screen.getByRole('heading', { name: 'Work Order registry' })).toBeTruthy();
  });

  it('opens on click, wires aria-controls to the body, and remembers it', () => {
    renderData();
    const btn = toggle('Business days');
    fireEvent.click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const body = document.getElementById(btn.getAttribute('aria-controls')!);
    expect(body).toBeTruthy();
    expect(within(body!).getByRole('radiogroup', { name: 'Month' })).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem(PANELS_STORAGE_KEY)!)).toEqual(['days']);
    fireEvent.click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
  });

  it('restores the stored set on mount, open on the first render', () => {
    window.localStorage.setItem(PANELS_STORAGE_KEY, JSON.stringify(['names', 'skills']));
    renderData();
    expect(toggle('Skill profiles').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Project names').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Dataset').getAttribute('aria-expanded')).toBe('false');
  });

  it('tolerates garbage in the stored value', () => {
    expect(parseOpen('not json')).toEqual([]);
    expect(parseOpen('{"a":1}')).toEqual([]);
    expect(parseOpen(null)).toEqual([]);
    expect(parseOpen(JSON.stringify(['days', 'nope', 3, null, 'days', {}]))).toEqual(['days']);
    window.localStorage.setItem(PANELS_STORAGE_KEY, '}{');
    renderData();
    expect(toggle('Dataset').getAttribute('aria-expanded')).toBe('false');
  });

  it('opens the panel named by the URL hash', () => {
    window.history.replaceState(null, '', '/#wo');
    renderData();
    expect(toggle('Work Order registry').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('Dataset').getAttribute('aria-expanded')).toBe('false');
  });

  // The page has no table of contents any more; the links that open a panel come
  // from the hero, the Contracting Gantt and the address bar. One on the page
  // stands in for them: the listener is on the document, not on a component.
  it('opens a panel when a same-page link to it is followed, even with the hash unchanged', () => {
    render(
      <ToastProvider>
        <a href="#dataset">Go to the dataset</a>
        <Data />
      </ToastProvider>,
    );
    const link = screen.getByRole('link', { name: 'Go to the dataset' });
    fireEvent.click(link);
    expect(toggle('Dataset').getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle('Dataset'));
    fireEvent.click(link);
    expect(toggle('Dataset').getAttribute('aria-expanded')).toBe('true');
  });

  it('expands and collapses all', () => {
    renderData();
    fireEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    for (const p of PANELS) expect(toggle(p.title).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    for (const p of PANELS) expect(toggle(p.title).getAttribute('aria-expanded')).toBe('false');
  });
});

describe('Business days', () => {
  // The seed overrides every month, so a month on the calendar has to be made.
  function clearFirst() {
    const key = s().data.businessDayOverrides[0].monthKey;
    s().setBusinessDayOverride(key, null);
  }

  // The model is rebuilt from the store on every change, as the page does.
  function LiveDays() {
    const data = useData();
    const live = useMemo(
      () => buildDataModel(dataModelInputFromState(data, { baselineValue: 0, flexValue: 0 })),
      [data],
    );
    return <BusinessDaysPanel model={live} />;
  }

  function renderDays() {
    const model = buildDataModel(
      dataModelInputFromState(s().data, { baselineValue: 0, flexValue: 0 }),
    );
    return {
      model,
      ...render(
        <PanelsProvider summaries={model.summaries}>
          <LiveDays />
        </PanelsProvider>,
      ),
    };
  }
  const open = () => fireEvent.click(toggle('Business days'));

  it('has one editor, not a form per month', () => {
    renderDays();
    open();
    expect(screen.getAllByRole('spinbutton')).toHaveLength(1);
    expect(screen.getAllByRole('radio').length).toBeGreaterThanOrEqual(3);
  });

  it('keeps the chip, the Select and the input on one month', () => {
    const { model } = renderDays();
    open();
    const months = model.quarters.flatMap((q) => q.months);
    const target = months[months.length - 1];
    const chip = screen.getByRole('radio', { name: new RegExp(`^${target.label}, `) });
    fireEvent.click(chip);
    expect((chip as HTMLInputElement).checked).toBe(true);
    expect(
      (screen.getByRole('combobox', { name: 'Month to edit' }) as HTMLSelectElement).value,
    ).toBe(target.monthKey);
    expect(
      screen.getByRole('spinbutton', { name: `Business days for ${target.label}` }),
    ).toBeTruthy();
    expect(screen.getByText(`${target.calendar}`, { selector: '.bde__cal b' })).toBeTruthy();

    const first = months[0];
    fireEvent.change(screen.getByRole('combobox', { name: 'Month to edit' }), {
      target: { value: first.monthKey },
    });
    expect(
      (screen.getByRole('radio', { name: new RegExp(`^${first.label}, `) }) as HTMLInputElement)
        .checked,
    ).toBe(true);
  });

  it('shows the input as the override, and a hand-set month in the chip name', () => {
    const { model } = renderDays();
    open();
    const set = model.quarters.flatMap((q) => q.months).find((m) => m.overridden)!;
    const chip = screen.getByRole('radio', { name: new RegExp(`^${set.label}, .*set by hand$`) });
    fireEvent.click(chip);
    expect(
      (screen.getByRole('spinbutton', { name: /Business days for/ }) as HTMLInputElement).value,
    ).toBe(String(set.override!.businessDays));
  });

  it('commits a typed value as that month’s override, then Use calendar clears it', () => {
    clearFirst();
    const { model } = renderDays();
    open();
    const plain = model.quarters.flatMap((q) => q.months).find((m) => !m.overridden)!;
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${plain.label}, `) }));
    const input = screen.getByRole('spinbutton', { name: /Business days for/ });
    fireEvent.change(input, { target: { value: '17' } });
    act(() => {
      fireEvent.blur(input);
    });
    expect(
      s().data.businessDayOverrides.find((o) => o.monthKey === plain.monthKey)?.businessDays,
    ).toBe(17);

    const reset = screen.getByRole('button', { name: 'Use calendar' });
    expect(reset.getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(reset);
    expect(s().data.businessDayOverrides.some((o) => o.monthKey === plain.monthKey)).toBe(false);
    expect(screen.getByRole('button', { name: 'Use calendar' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });

  it('does not clear anything on an emptied box or a negative number', () => {
    const { model } = renderDays();
    open();
    const set = model.quarters.flatMap((q) => q.months).find((m) => m.overridden)!;
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${set.label}, `) }));
    const input = screen.getByRole('spinbutton', { name: /Business days for/ });
    fireEvent.change(input, { target: { value: '' } });
    act(() => {
      fireEvent.blur(input);
    });
    fireEvent.change(input, { target: { value: '-3' } });
    act(() => {
      fireEvent.blur(input);
    });
    expect(s().data.businessDayOverrides.some((o) => o.monthKey === set.monthKey)).toBe(true);
  });
});
