// The Combined team popup used to render every quarter its picked projects
// touched, in a 960px modal, in `fit` mode.
//
// Two projects on the seed horizon plus one extended by a quarter produced ten
// columns; the real dataset produced twenty-seven, and DataGrid's `fit` mode
// compressed them until the headers read "S…", "O…" and the values read "0…".
// The page behind the modal was quarter-scoped the whole time (Demand hides
// projects whose effort sits entirely elsewhere) and the modal's own header
// teased one quarter's average, so the grid was the only thing disagreeing.
//
// The seed spans exactly one quarter, which is why the first test EXTENDS a
// project first: without that, the old code and the new code render the same
// five columns and this file would pass against the bug.

import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { SelectedQuarterProvider } from '@/state/quarter';
import { useStore } from '@/state/store';
import { CombinedTeamModal } from './CombinedTeamModal';

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

function renderModal(projectIds: string[]) {
  return render(
    <SelectedQuarterProvider>
      <CombinedTeamModal open onClose={() => {}} projectIds={projectIds} />
    </SelectedQuarterProvider>,
  );
}

// The provider picks its own default quarter from the clock and the data, so
// read it off the header rather than hardcoding a key that expires.
/**
 * The modal's DOM root.
 *
 * NOT RTL's render `container`: `Modal` portals to `document.body`, because
 * `.project-card` carries a `backdrop-filter` and that makes it the containing
 * block for the backdrop's `position: fixed` — see src/components/ui/Modal.tsx.
 * Everything here reaches for the panel by class, so the document is the right
 * root and `container` was only ever incidentally correct.
 */
function panel(): HTMLElement {
  const el = document.querySelector<HTMLElement>('.ui-modal');
  if (!el) throw new Error('the combined-team modal is not open');
  return el;
}

function selectedQuarterFrom(container: HTMLElement): string {
  const label = container.querySelector('.combined-team__avg-label');
  const q = label?.textContent?.replace(/^Avg\s*·\s*/, '').trim();
  expect(q).toMatch(/^Q[1-4]\.\d{2}$/);
  return q!;
}

describe('CombinedTeamModal is scoped to the selected quarter', () => {
  it('shows the selected quarter’s three months and one Avg — not every quarter the projects touch', () => {
    // prj-01 now runs a quarter past the others: the union the modal used to
    // follow is six months, the selected quarter is still three.
    const added = s().extendProjectHorizon('prj-01', { edge: 'end', months: 3 });
    expect(added).toBeTruthy();
    expect(s().data.estimateMonths.length).toBe(6);

    renderModal(['prj-01', 'prj-02']);
    const container = panel();
    const quarter = selectedQuarterFrom(container);

    // Leaf columns only — the band row above them is scope="colgroup".
    const heads = [...container.querySelectorAll('th[scope="col"]')].map((th) =>
      th.textContent?.trim(),
    );
    expect(heads).toHaveLength(5);
    expect(heads[0]).toBe('Skill');
    expect(heads[4]).toBe(`Avg${quarter}`);

    // The extended quarter's first month must not have a column, and the
    // Overall average is gone — over one quarter it duplicated the Avg.
    expect(heads.some((h) => h?.includes('Oct'))).toBe(false);
    expect(heads.some((h) => h?.includes('Overall'))).toBe(false);

    // One band over the three months; the skill and Avg columns sit outside it.
    // A miscount here throws inside assertBandGroups before this line runs.
    const bands = [...container.querySelectorAll('th[scope="colgroup"]')];
    expect(bands.map((b) => b.textContent?.trim())).toEqual(['', quarter, '']);
    expect(bands[1]?.getAttribute('colspan')).toBe('3');
  });

  it('says the same average in the header and the footer', () => {
    // PARITY. The header teaser and the footer's Avg cell are now the same
    // function over the same three months, so a divergence means one of them
    // kept a stale month list.
    renderModal(['prj-01', 'prj-02']);
    const container = panel();

    const teaser = container.querySelector('.combined-team__avg-value')?.textContent?.trim();
    expect(teaser).toMatch(/^[\d.]+ FTE\/mo$/);

    const footerCells = [...container.querySelectorAll('tfoot td, tfoot th')];
    expect(footerCells).toHaveLength(5);
    expect(footerCells[0]?.textContent?.trim()).toBe('Total team');
    expect(footerCells[4]?.textContent?.trim()).toBe(teaser?.replace(' FTE/mo', ''));
  });
});
