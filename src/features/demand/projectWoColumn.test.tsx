// The collapsed card's Work Order column.
//
// A collapsed card has to say WHICH Work Order the project is on, and it used to
// say it only by repeating the code inside a "Q3.26 · WO06 €12k" chip per
// quarter. The column replaces that: one chip after the name carrying the
// distinct codes, with the quarter chips left as plain labels and no euro on any
// of them. Per-quarter money lives in the expanded stat strip, beside the same
// code — the last test here pins that it did not go missing.
//
// jsdom applies no stylesheet, so this file proves what is RENDERED and which
// class it wears, and nothing about how it paints. The geometry (no overflow at
// 900 / 1440 / 1920) was measured in a browser and is in the PR.

import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@/domain/types';
import { useStore } from '@/state/store';
import { ProjectCard } from './ProjectCard';

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

/** A seeded project with its horizon and Work Orders replaced. */
function withWo(
  months: string[],
  woByQuarter: Record<string, string>,
  extra: Partial<Project> = {},
): Project {
  return { ...s().data.projects[0]!, estimateMonths: months, woByQuarter, ...extra };
}

const Q3 = ['2026-07', '2026-08', '2026-09'];
const Q3Q4 = [...Q3, '2026-10', '2026-11', '2026-12'];

function renderCollapsed(project: Project) {
  render(<ProjectCard project={project} collapsed onToggleCollapsed={() => {}} />);
  return document.querySelector('.project-card__header') as HTMLElement;
}

describe('the Work Order chip', () => {
  it('shows one code when every quarter is on one Work Order', () => {
    const header = renderCollapsed(withWo(Q3Q4, { 'Q3.26': 'SOW-A1', 'Q4.26': 'SOW-A1' }));
    const chip = header.querySelector('.pc-wo') as HTMLElement;

    expect(chip.textContent).toBe('SOW-A1');
    expect(chip.className).toContain('chip--contracted');
  });

  it('shows two codes in quarter order with an arrow between them', () => {
    // Keys deliberately written out of order: the sequence is the quarters', not
    // the object's.
    const header = renderCollapsed(withWo(Q3Q4, { 'Q4.26': 'SOW-B2', 'Q3.26': 'SOW-A1' }));
    const chip = header.querySelector('.pc-wo') as HTMLElement;

    expect(chip.textContent?.replace(/\s+/g, ' ').trim()).toBe('SOW-A1 › SOW-B2');
    expect(chip.className).toContain('chip--contracted');
  });

  it('reads Pipeline, in the pipeline register, when no quarter is on a Work Order', () => {
    const header = renderCollapsed(withWo(Q3Q4, {}));
    const chip = header.querySelector('.pc-wo') as HTMLElement;

    expect(chip.textContent).toBe('Pipeline');
    expect(chip.className).toContain('chip--pipeline');
    expect(chip.className).not.toContain('chip--contracted');
  });

  it('carries a long code whole in the DOM, for CSS to truncate and a tooltip to restore', () => {
    const code = 'SOW-2026-PLATFORM-EXT-04';
    const header = renderCollapsed(withWo(Q3, { 'Q3.26': code }));
    const chip = header.querySelector('.pc-wo') as HTMLElement;

    expect(chip.textContent).toBe(code);
    expect(chip.getAttribute('title')).toContain(code);
  });

  it('names every Work Order, with its label, to a screen reader', () => {
    renderCollapsed(withWo(Q3Q4, { 'Q3.26': 'SOW-A1', 'Q4.26': 'SOW-B2' }));
    const labelFor = (code: string) => {
      const sow = s().data.sows.find((x) => x.code === code)!;
      return sow.label ? `${code} — ${sow.label}` : code;
    };

    const chip = screen.getByRole('img', { name: /^Work Order / });
    const name = chip.getAttribute('aria-label')!;
    expect(name).toBe(`Work Order ${labelFor('SOW-A1')}, then ${labelFor('SOW-B2')}`);
  });

  it('says in its name which quarters are still pipeline', () => {
    renderCollapsed(withWo(Q3Q4, { 'Q3.26': 'SOW-A1' }));

    expect(screen.getByRole('img', { name: /^Work Order SOW-A1/ })).toHaveAccessibleName(
      /Not yet on a Work Order: Q4\.26$/,
    );
  });

  it('names the pipeline state as text, not only as a colour', () => {
    renderCollapsed(withWo(Q3, {}));

    expect(screen.getByRole('img', { name: 'Pipeline — not yet on a Work Order' })).toBeTruthy();
  });

  it('sits right after the name, before the estimate', () => {
    const header = renderCollapsed(withWo(Q3, { 'Q3.26': 'SOW-A1' }));
    const cells = Array.from(header.children).map((el) => el.className);
    const at = (cls: string) => cells.findIndex((c) => c.includes(cls));

    expect(at('pc-sum__name')).toBeGreaterThan(-1);
    expect(at('pc-sum__wo')).toBe(at('pc-sum__name') + 1);
    expect(at('pc-sum__value')).toBe(at('pc-sum__wo') + 1);
  });
});

describe('what the rest of the collapsed row no longer says', () => {
  it('prints the quarter and nothing else on each quarter chip', () => {
    const header = renderCollapsed(withWo(Q3Q4, { 'Q3.26': 'SOW-A1', 'Q4.26': 'SOW-B2' }));
    const chips = Array.from(header.querySelectorAll('.pc-quarter')).map((el) => el.textContent);

    expect(chips).toEqual(['Q3.26', 'Q4.26']);
  });

  it('marks each quarter chip contracted or pipeline by class and by accessible name', () => {
    const header = renderCollapsed(withWo(Q3Q4, { 'Q3.26': 'SOW-A1' }));
    const [q3, q4] = Array.from(header.querySelectorAll('.pc-quarter')) as HTMLElement[];

    expect(q3!.className).toContain('chip--contracted');
    expect(q4!.className).toContain('chip--pipeline');
    expect(q3).toHaveAccessibleName(/^Q3\.26 — SOW-A1/);
    expect(q4).toHaveAccessibleName('Q4.26 — pipeline, not yet on a Work Order');
  });

  it('carries no euro amount on any chip, split funding included', () => {
    const header = renderCollapsed(
      withWo(
        Q3Q4,
        { 'Q3.26': 'SOW-A1', 'Q4.26': 'SOW-B2' },
        { fundingSplit: { secondarySource: 'D&A', secondaryPct: 30 } },
      ),
    );

    expect(header.querySelector('.chip__amt')).toBeNull();
    for (const chip of Array.from(header.querySelectorAll('.chip'))) {
      expect(chip.textContent).not.toMatch(/€|\d+k\b/);
    }
  });

  it('still shows both funding sources of a split, as codes', () => {
    const header = renderCollapsed(
      withWo(
        Q3,
        {},
        { fundingSource: 'EOS Core', fundingSplit: { secondarySource: 'D&A', secondaryPct: 30 } },
      ),
    );
    const funding = header.querySelector('.pc-sum__funding') as HTMLElement;

    expect(within(funding).getByText('EOS Core')).toBeTruthy();
    expect(within(funding).getByText('D&A')).toBeTruthy();
  });

  it('keeps the total estimate and the controls the other tests rely on', () => {
    const project = withWo(Q3, { 'Q3.26': 'SOW-A1' }, { clientEstimate: 120000 });
    const header = renderCollapsed(project);

    expect(header.querySelector('.pc-sum__value')?.textContent).toMatch(/120/);
    expect(
      screen.getByRole('button', { name: `Details for ${project.name}`, expanded: false }),
    ).toBeTruthy();
  });
});

describe('where the per-quarter money went', () => {
  it('is in the expanded stat strip, quarter by quarter, beside each WO code', () => {
    const project = withWo(
      Q3Q4,
      { 'Q3.26': 'SOW-A1', 'Q4.26': 'SOW-B2' },
      { clientEstimate: 240000 },
    );
    render(<ProjectCard project={project} collapsed={false} onToggleCollapsed={() => {}} />);

    const breakdown = document.querySelector('.stat-strip__breakdown') as HTMLElement;
    const items = Array.from(breakdown.querySelectorAll('.stat-strip__breakdown-item'));

    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toMatch(/Q3\.26.*€.*SOW-A1/);
    expect(items[1]!.textContent).toMatch(/Q4\.26.*€.*SOW-B2/);
  });
});
