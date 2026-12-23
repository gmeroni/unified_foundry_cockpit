// The project description popup, and the one number in it that matters.
//
// WHY THIS FILE EXISTS. `description` is the only field recording WHY an
// estimate exists and who asked for it -- there is no `requestedBy`, which
// projectFinder.ts:12-14 says in as many words. Nothing below the UI limits its
// length: the column is `text NOT NULL` (db/schema.sql:176) and both validators
// assert only `string` (db/wire.ts:243, src/state/validation.ts:158-160). So
// the textarea's `maxLength` is the ONLY cap in the system, and `maxLength`
// fails silently -- it does not reject a paste, it truncates it and says
// nothing.
//
// That is not hypothetical. The cap used to be 600, and two live descriptions
// were found cut mid-word at exactly 600 characters, one of them ending
// "Anything beyond the migr". The words were gone and no file in any repo still
// had them. A number nobody was watching ate client scope.
//
// So the cap is pinned here, and the tooltip clamp with it: the card renders the
// description into a `title` attribute, and before the clamp that meant a native
// tooltip tried to draw two thousand characters.

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { Demand } from './index';

const s = () => useStore.getState();

/** The cap in ProjectDescriptionDialog.tsx. Duplicated on purpose: a test that
 *  imported the constant would pass no matter what the constant became. */
const MAX_LEN = 2400;

/** Long enough to have been eaten by the old 600 cap, short enough to fit now.
 *  Trimmed at construction because the dialog commits `draft.trim()`, so an
 *  untrimmed fixture would fail the Save assertion for a reason about the
 *  fixture rather than about the code. */
const LONG = `Scope: ${'a governed transformation layer, documented and testable. '.repeat(30)}`
  .slice(0, 2000)
  .trim();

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

function renderDemand() {
  return render(
    <SelectedQuarterProvider>
      <Demand />
    </SelectedQuarterProvider>,
  );
}

/** The note button only exists on an EXPANDED card, so every test needs this. */
async function expandFirstProject(user: ReturnType<typeof userEvent.setup>) {
  const project = s().data.projects[0]!;
  const expand = screen.queryByRole('button', {
    name: `Details for ${project.name}`,
    expanded: false,
  });
  if (expand) await user.click(expand);
  return project;
}

describe('the description popup', () => {
  it('lets a proposal summary through at a length the old cap would have eaten', async () => {
    const user = userEvent.setup();
    renderDemand();
    const project = await expandFirstProject(user);

    await user.click(screen.getByRole('button', { name: /description (of|to) /i }));

    const box = screen.getByRole('textbox', {
      name: `Description for ${project.name}`,
    }) as HTMLTextAreaElement;

    // The cap itself. 600 would fail this line, which is the whole point.
    expect(box.maxLength).toBe(MAX_LEN);

    // The widening has to reach the PANEL. `.ui-modal` is max-width: 560px, so a
    // width rule on the dialog's own div does not widen anything -- it overflows
    // the scrolling body and pushes half of every line out of sight. jsdom has
    // no layout and cannot see the pixels, but it can see the wiring, and the
    // wiring is what was wrong: this asserts the class reaches the panel that
    // ProjectDescriptionDialog.css targets.
    expect(document.querySelector('.ui-modal.desc-dialog-modal')).toBeTruthy();
    expect(LONG.length).toBeGreaterThan(600);

    await user.clear(box);
    await user.paste(LONG);

    // Not truncated: every character survived the paste.
    expect(box.value).toBe(LONG);
    expect(box.value.length).toBe(LONG.length);
    expect(screen.getByText(`${LONG.length}/${MAX_LEN}`)).toBeTruthy();
  });

  it('commits on Save and discards on Cancel, because the draft is local until then', async () => {
    const user = userEvent.setup();
    renderDemand();
    const project = await expandFirstProject(user);
    const before = s().data.projects.find((p) => p.id === project.id)!.description;

    const open = () => user.click(screen.getByRole('button', { name: /description (of|to) /i }));
    const box = () =>
      screen.getByRole('textbox', {
        name: `Description for ${project.name}`,
      }) as HTMLTextAreaElement;

    // Cancel: the store must not have moved.
    await open();
    await user.clear(box());
    await user.paste('thrown away');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(s().data.projects.find((p) => p.id === project.id)!.description).toBe(before);

    // Save: it must — and it commits the TRIMMED draft, so padding a paste with
    // stray newlines cannot quietly spend the character budget.
    await open();
    await user.clear(box());
    await user.paste(`\n\n  ${LONG}  \n`);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(s().data.projects.find((p) => p.id === project.id)!.description).toBe(LONG);
  });

  it('clamps the card tooltip rather than pouring the whole description into a title', async () => {
    const user = userEvent.setup();
    const project = s().data.projects[0]!;
    s().updateProject(project.id, { description: LONG });

    renderDemand();
    await expandFirstProject(user);

    const note = screen.getByRole('button', { name: /^Edit description of / });
    const title = note.getAttribute('title')!;

    // It shows the opening of the text, on one line, and stops.
    expect(title.length).toBeLessThan(LONG.length);
    expect(title.length).toBeLessThanOrEqual(181); // 180 + the ellipsis
    expect(title.endsWith('…')).toBe(true);
    expect(title).toContain('Scope:');
    expect(title).not.toContain('\n');
  });

  it('SAYS SO when a paste is too long, instead of silently eating the tail', async () => {
    // The defect that motivated the whole change was not "600 is too small" --
    // it was `maxLength` discarding characters with no feedback. Raising the cap
    // to 2400 moves that cliff; it does not remove it. This pins the fence.
    const user = userEvent.setup();
    renderDemand();
    const project = await expandFirstProject(user);

    await user.click(screen.getByRole('button', { name: /description (of|to) /i }));
    const box = screen.getByRole('textbox', {
      name: `Description for ${project.name}`,
    }) as HTMLTextAreaElement;

    await user.clear(box);
    await user.paste('x'.repeat(MAX_LEN + 250));

    // The browser truncated, as it always does...
    expect(box.value.length).toBe(MAX_LEN);
    // ...but the user is told how much went missing, rather than finding out
    // later from a sentence that stops mid-word.
    expect(screen.getByText(/250 characters did not fit/i)).toBeTruthy();

    // And the warning clears once there is room again.
    await user.clear(box);
    await user.paste('short');
    expect(screen.queryByText(/did not fit/i)).toBeNull();
  });

  it('offers to ADD rather than EDIT when there is no description yet', async () => {
    const user = userEvent.setup();
    const project = s().data.projects[0]!;
    s().updateProject(project.id, { description: '' });

    renderDemand();
    await expandFirstProject(user);

    const note = screen.getByRole('button', { name: /^Add description to / });
    expect(note.getAttribute('title')).toBe('Add a description');
  });
});
