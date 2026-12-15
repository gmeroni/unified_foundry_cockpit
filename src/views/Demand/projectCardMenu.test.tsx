// What the expanded card's header offers, and what it deliberately does not.
//
// The header used to be six icon buttons of equal weight, which is a row with no
// hierarchy: nothing in it read as the thing you wanted. Two are now visible and
// the rest are behind a kebab, so this file is about the SPLIT rather than about
// any one action — archiveAndShift.test.tsx still owns what Shift and Archive
// actually do, and projectDescription.test.tsx owns the description dialog.
//
// THAT OTHER FILE NEEDED NO EDITS FOR THIS CHANGE, and that is load-bearing
// rather than lucky: keeping the description button's role, name and title
// identical is what proves it stayed out of the menu. If someone later moves it
// in, that file breaks — which is the alarm we want, and it is why the
// assertions here are about POSITION and not about names.
//
// Menu.test.tsx owns the keyboard model, the portal and the focus contract. None
// of that is repeated here.

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Demand } from './index';

const s = () => useStore.getState();

// jsdom ships no layout and therefore no scrollIntoView; "Add project" calls it.
const noScroll = () => {};
beforeAll(() => {
  Element.prototype.scrollIntoView = noScroll;
});
afterAll(() => {
  delete (Element.prototype as unknown as Record<string, unknown>).scrollIntoView;
});

beforeEach(() => {
  s().resetToSeed();
});

/** The first seeded project, expanded. Returns its name. */
async function expandFirst(user: ReturnType<typeof userEvent.setup>): Promise<string> {
  const name = s().data.projects[0]!.name;
  render(
    <SelectedQuarterProvider>
      <Demand />
    </SelectedQuarterProvider>,
  );
  await user.click(screen.getByRole('button', { name: `Details for ${name}`, expanded: false }));
  return name;
}

const kebab = (name: string) => screen.getByRole('button', { name: `More actions for ${name}` });

describe('what stays visible on the header', () => {
  it('offers exactly two controls in the actions slot: Duplicate and the kebab', async () => {
    const user = userEvent.setup();
    const name = await expandFirst(user);

    const actions = document.querySelector('.attr-bar__actions')!;
    const buttons = within(actions as HTMLElement).getAllByRole('button');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAccessibleName(`Duplicate project ${name}`);
    expect(buttons[1]).toHaveAccessibleName(`More actions for ${name}`);
  });

  it('puts the description control beside the NAME, not in the actions slot', async () => {
    const user = userEvent.setup();
    await expandFirst(user);

    const description = screen.getByRole('button', { name: /description (of|to) /i });
    const title = document.querySelector('.attr-bar__title')!;
    const actions = document.querySelector('.attr-bar__actions')!;

    expect(title.contains(description)).toBe(true);
    expect(actions.contains(description)).toBe(false);
    // And it is next to the input it describes, in the same box.
    expect(title.querySelector('.attr-bar__name')).toBeTruthy();
  });
});

describe('what the kebab hides', () => {
  it.each(['Shift months', 'Remove project'])(
    'keeps %s unreachable until opened',
    async (label) => {
      const user = userEvent.setup();
      const name = await expandFirst(user);

      expect(screen.queryByRole('menuitem', { name: label })).toBeNull();
      await user.click(kebab(name));
      expect(screen.getByRole('menuitem', { name: label })).toBeTruthy();
    },
  );

  it('keeps Archive unreachable until opened, as a toggle', async () => {
    const user = userEvent.setup();
    const name = await expandFirst(user);

    expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
    await user.click(kebab(name));
    const archive = screen.getByRole('menuitemcheckbox', { name: 'Archive' });
    // `aria-checked` is the direct translation of the `aria-pressed` button it
    // replaces, and this project is not archived.
    expect(archive).toHaveAttribute('aria-checked', 'false');
  });

  it('carries the created date as text in the footer, not as a command', async () => {
    const user = userEvent.setup();
    const name = await expandFirst(user);
    await user.click(kebab(name));

    // On screen and readable without hovering anything — it was a hover-only
    // `title` on a non-interactive <span> before. Queried on the footer element
    // rather than by text, because the date is a <time> child and the string is
    // therefore split across two nodes.
    const footer = document.querySelector('.ui-menu__footer')!;
    expect(footer.textContent).toMatch(/^Created \S/);
    // The machine-readable value rides in the attribute, since `formatDate`
    // produces a display string and `createdAt` is ISO.
    expect(footer.querySelector('time')).toHaveAttribute(
      'dateTime',
      s().data.projects[0]!.createdAt,
    );

    // But NOT a menu item: it is not a command, and a dead focus stop is
    // exactly what this menu was built to remove.
    expect(screen.queryByRole('menuitem', { name: /Created/ })).toBeNull();
    // And not owned by `role="menu"`, which may only own menuitems and
    // separators — a stray <p> in there makes a screen reader miscount.
    expect(screen.getByRole('menu').contains(footer)).toBe(false);
  });

  it('shows the sentences that used to be hover-only titles', async () => {
    // The substantive win. "Keep the project, take it out of every figure" was
    // reachable only by a mouse user who hovered an icon and waited.
    const user = userEvent.setup();
    const name = await expandFirst(user);
    await user.click(kebab(name));

    expect(screen.getByText(/take it out of every figure/i)).toBeTruthy();
    expect(screen.getByText(/keeping the monthly effort/i)).toBeTruthy();
  });
});

describe('Remove is still guarded', () => {
  it('routes through the confirm dialog and leaves the project alone until then', async () => {
    const user = userEvent.setup();
    const before = s().data.projects.length;
    const name = await expandFirst(user);

    await user.click(kebab(name));
    await user.click(screen.getByRole('menuitem', { name: 'Remove project' }));

    expect(screen.getByText(/This cannot be undone/i)).toBeTruthy();
    expect(s().data.projects).toHaveLength(before);

    await user.click(screen.getByRole('button', { name: 'Remove' }));
    expect(s().data.projects).toHaveLength(before - 1);
  });
});

describe('the popover escapes the card', () => {
  it('is not a descendant of .project-card', async () => {
    // `.card` sets `backdrop-filter`, which makes every card its own stacking
    // context — so a z-index inside one cannot lift a popover above the NEXT
    // card. Menu.tsx's header has the argument; jsdom can only see the
    // structural half, which is the half that regresses.
    const user = userEvent.setup();
    const name = await expandFirst(user);
    await user.click(kebab(name));

    const popover = document.querySelector('.ui-menu__popover')!;
    expect(popover.closest('.project-card')).toBeNull();
    expect(popover.parentElement).toBe(document.body);
  });
});
