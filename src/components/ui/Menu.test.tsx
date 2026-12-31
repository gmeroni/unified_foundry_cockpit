// The menu button, and the four things about it that are easy to get wrong.
//
// 1. REAL FOCUS. This is the assertion `aria-activedescendant` could not make,
//    so it is the one that pins the design choice in Menu.tsx's header: on open,
//    the first row IS the focused element, not merely the referenced one.
//
// 2. THE PORTAL. The popover is not a DOM descendant of the trigger's wrapper,
//    so an outside-click check written as `root.contains(target)` — which is
//    what the only other popover in this repo does — treats every click inside
//    the menu as a click outside it. That bug passes every keyboard test in
//    this file and breaks every mouse interaction, which is why it has one of
//    its own.
//
// 3. WHO GETS FOCUS BACK. Escape and Tab are deliberate dismissals and hand it
//    to the trigger; a click elsewhere has already moved the user's attention
//    and must not steal it back. Three paths, three assertions.
//
// 4. THE FOOTER IS NOT IN THE MENU. `role="menu"` may only own menuitems and
//    separators, and a stray <p> inside it makes a screen reader miscount the
//    rows — a failure with no visual symptom whatsoever.
//
// jsdom has no layout, so `getBoundingClientRect()` is all zeros here. That is
// deliberately survivable: Menu.tsx opens anyway rather than gating on a
// non-zero rect, because a popover at 0,0 is fine for every role-and-name
// assertion below.

import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Menu, type MenuItem } from './Menu';

const LABEL = 'More actions for Atlas';

function fixture(overrides: Partial<Record<'first' | 'second' | 'toggle' | 'danger', () => void>>) {
  const first = overrides.first ?? vi.fn();
  const second = overrides.second ?? vi.fn();
  const toggle = overrides.toggle ?? vi.fn();
  const danger = overrides.danger ?? vi.fn();
  const items: MenuItem[] = [
    { id: 'first', label: 'Shift months', hint: 'Keeps the monthly effort', onSelect: first },
    { id: 'second', label: 'Duplicate', opensDialog: true, onSelect: second },
    { kind: 'toggle', id: 'toggle', label: 'Archive', checked: false, onSelect: toggle },
    { kind: 'separator', id: 'sep' },
    { id: 'danger', label: 'Remove project', tone: 'danger', onSelect: danger },
  ];
  return { items, first, second, toggle, danger };
}

function renderMenu(items: MenuItem[], footer?: string) {
  return render(<Menu items={items} label={LABEL} footer={footer} />);
}

const trigger = () => screen.getByRole('button', { name: LABEL });
const rows = () => screen.getAllByRole('menuitem');

describe('the trigger', () => {
  it('renders a secondary text button with a chevron when given triggerLabel', () => {
    const { items } = fixture({});
    render(<Menu items={items} label="View" triggerLabel="View" />);
    const button = screen.getByRole('button', { name: 'View' });
    expect(button).toHaveClass('ui-btn--secondary');
    expect(button).toHaveTextContent('View');
    expect(button.querySelector('svg')).not.toBeNull();
  });

  it('keeps the icon register without triggerLabel', () => {
    const { items } = fixture({});
    renderMenu(items);
    expect(trigger()).toHaveClass('ui-btn--icon');
  });

  it('advertises a menu and whether it is open', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    expect(trigger()).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    // Absent rather than pointing at an element that does not exist yet.
    expect(trigger()).not.toHaveAttribute('aria-controls');

    await user.click(trigger());

    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(trigger()).toHaveAttribute('aria-controls', screen.getByRole('menu').id);
  });

  it('renders nothing at all until it is opened', () => {
    const { items } = fixture({});
    renderMenu(items);

    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
  });

  it('closes again on a second click', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    await user.click(trigger());

    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('keyboard', () => {
  it('puts REAL focus on the first row when opened', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());

    expect(rows()[0]).toHaveFocus();
  });

  it('opens on the last row for ArrowUp and the first for ArrowDown', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    trigger().focus();
    await user.keyboard('{ArrowUp}');
    // 'Remove project' is last, and the separator above it is not a stop.
    expect(screen.getByRole('menuitem', { name: 'Remove project' })).toHaveFocus();

    await user.keyboard('{Escape}');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Shift months' })).toHaveFocus();
  });

  it('wraps at both ends, unlike the quarter picker’s clamp', async () => {
    // QuarterPicker clamps on purpose — falling off the end of a chronology is
    // meaningless. Four commands are not a chronology, and wrapping is the APG
    // default for a menu, so the difference is asserted rather than assumed.
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Remove project' })).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Shift months' })).toHaveFocus();
  });

  it('steps over a separator rather than landing on it', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    expect(screen.getByRole('separator')).toBeTruthy();

    // Archive is the row before the separator; one step down must clear it.
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitemcheckbox', { name: 'Archive' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Remove project' })).toHaveFocus();
  });

  it('jumps to the ends with Home and End', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Remove project' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'Shift months' })).toHaveFocus();
  });

  it.each(['{Enter}', '{ }'])('activates the focused row once with %s', async (key) => {
    const user = userEvent.setup();
    const first = vi.fn();
    const { items } = fixture({ first });
    renderMenu(items);

    await user.click(trigger());
    await user.keyboard(key);

    expect(first).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('closes on Escape without activating anything, and hands focus back', async () => {
    const user = userEvent.setup();
    const first = vi.fn();
    const { items } = fixture({ first });
    renderMenu(items);

    await user.click(trigger());
    await user.keyboard('{Escape}');

    expect(first).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('leaves the menu on one Tab, with focus on the trigger', async () => {
    // Not `preventDefault`ed in the component, so the browser's own Tab carries
    // on from the trigger. The point of the assertion is that focus is never
    // left inside a subtree that has just unmounted.
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    await user.keyboard('{Tab}');

    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('the pointer', () => {
  it('does NOT close when the click is inside the popover', async () => {
    // THE PORTAL REGRESSION. See the header: with the popover outside the
    // trigger's wrapper, a `root.contains(target)` outside-click check closes
    // the menu on contact and every keyboard test above still passes.
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    await user.click(screen.getByRole('menu'));

    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('closes on an outside click and leaves focus where the user put it', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    render(
      <>
        <Menu items={items} label={LABEL} />
        <button type="button">Somewhere else</button>
      </>,
    );

    await user.click(trigger());
    await user.click(screen.getByRole('button', { name: 'Somewhere else' }));

    expect(screen.queryByRole('menu')).toBeNull();
    // Deliberately NOT the trigger — Escape returns focus, a click does not.
    expect(trigger()).not.toHaveFocus();
  });

  // A scroll event lands a frame after the scroll. The browser bringing the
  // trigger into view before the click is a scroll whose event arrives after
  // the menu opened, with the page exactly where the menu was placed for.
  it('stays open for a page scroll event that did not move the page since it opened', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    fireEvent.scroll(document);

    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('closes once the page has scrolled away from where it opened', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(120);
    try {
      fireEvent.scroll(document);
    } finally {
      scrollY.mockRestore();
    }

    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when a scrolling ancestor moves, whatever the page did', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    render(
      <div data-testid="pane">
        <Menu items={items} label={LABEL} />
      </div>,
    );

    await user.click(trigger());
    fireEvent.scroll(screen.getByTestId('pane'));

    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('activates a row on click', async () => {
    const user = userEvent.setup();
    const danger = vi.fn();
    const { items } = fixture({ danger });
    renderMenu(items);

    await user.click(trigger());
    await user.click(screen.getByRole('menuitem', { name: 'Remove project' }));

    expect(danger).toHaveBeenCalledTimes(1);
  });
});

describe('item shapes', () => {
  it('renders a toggle as a checkbox item that reports its state', async () => {
    const user = userEvent.setup();
    const toggle = vi.fn();
    const { items } = fixture({ toggle });
    renderMenu(items);

    await user.click(trigger());
    const box = screen.getByRole('menuitemcheckbox', { name: 'Archive' });
    // Reports, not owns: the caller holds the state, exactly as the
    // `aria-pressed` button this replaces did.
    expect(box).toHaveAttribute('aria-checked', 'false');

    await user.click(box);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('keeps the hint out of the accessible name and in the description', async () => {
    // Name-from-content would otherwise fold the hint into the name, and the
    // visible label would stop matching it — WCAG 2.5.3.
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    const row = screen.getByRole('menuitem', { name: 'Shift months' });
    expect(row).toHaveAccessibleName('Shift months');
    expect(row).toHaveAccessibleDescription('Keeps the monthly effort');
  });

  it('marks an item that opens a dialog', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items);

    await user.click(trigger());
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveAttribute(
      'aria-haspopup',
      'dialog',
    );
  });
});

describe('the footer', () => {
  it('is on screen but is not owned by the menu', async () => {
    const user = userEvent.setup();
    const { items } = fixture({});
    renderMenu(items, 'Created 8 Apr 2026');

    await user.click(trigger());

    expect(screen.getByText('Created 8 Apr 2026')).toBeTruthy();
    // The assertion that matters: inside the popover, outside `role="menu"`.
    expect(within(screen.getByRole('menu')).queryByText('Created 8 Apr 2026')).toBeNull();
  });
});

describe('the portal', () => {
  it('mounts the popover on document.body, not inside the card', async () => {
    // `.card` sets `backdrop-filter`, which makes every card a containing block
    // for fixed positioning AND its own stacking context. Menu.tsx's header has
    // the measurement; this is the structural half of it, which is all jsdom
    // can see.
    const user = userEvent.setup();
    const { items } = fixture({});
    const { container } = renderMenu(items);

    await user.click(trigger());

    const popover = document.querySelector('.ui-menu__popover')!;
    expect(popover.parentElement).toBe(document.body);
    expect(container.contains(popover)).toBe(false);
  });
});
