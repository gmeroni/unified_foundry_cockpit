// The expanded card's stat strip: every € with its man-days in brackets, and
// the ADR tile that replaced Effort.
//
// jsdom applies no stylesheet, so this proves what is RENDERED and in which
// tile, and nothing about how it paints. The seed carries no client Estimates,
// so each test that needs one sets it.

import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { computeCost } from '@/engine';
import { projectEffortSplit } from '@/derive/project';
import { formatMD, formatMoney, formatSignedMD } from '@/lib/format';
import { useStore } from '@/state/store';
import { ProjectCard } from './ProjectCard';

const s = () => useStore.getState();
const ID = 'prj-01';

beforeEach(() => {
  s().resetToSeed();
});

/** The strip's tiles, keyed by their label. */
function renderTiles(): Record<string, HTMLElement> {
  const project = s().data.projects.find((p) => p.id === ID)!;
  render(<ProjectCard project={project} collapsed={false} onToggleCollapsed={() => {}} />);
  const tiles: Record<string, HTMLElement> = {};
  for (const item of document.querySelectorAll<HTMLElement>('.stat-strip > .stat-strip__item')) {
    const label = item.querySelector('.stat-strip__label')?.textContent ?? '';
    tiles[label] = item;
  }
  return tiles;
}

function expected() {
  const data = s().data;
  const project = data.projects.find((p) => p.id === ID)!;
  return projectEffortSplit(project, computeCost(data), data.rateConfig.baselineRate);
}

const md = (tile: HTMLElement) => tile.querySelector('.stat-strip__md')?.textContent ?? null;

describe('the stat strip, in € and (MD)', () => {
  it('is one row: Estimate, Actual, Variance and ADR — no Effort tile', () => {
    expect(Object.keys(renderTiles())).toEqual(['Estimate', 'Actual', 'Variance', 'ADR']);
  });

  it('puts each figure’s man-days in brackets beside it', () => {
    s().updateProject(ID, { clientEstimate: 160000 });
    const tiles = renderTiles();
    const e = expected();

    expect(md(tiles.Estimate!)).toBe(`(${formatMD(e.estimateMD!)})`);
    expect(md(tiles.Actual!)).toBe(`(${formatMD(e.actualMD)})`);
    expect(md(tiles.Variance!)).toBe(`(${formatSignedMD(e.varianceMD!)})`);
  });

  it('shows the ADR the Estimate was converted at, and they reconcile', () => {
    s().updateProject(ID, { clientEstimate: 160000 });
    const tiles = renderTiles();
    const e = expected();

    expect(e.rateBasis).toBe('project');
    expect(tiles.ADR!.querySelector('.stat-strip__value')!.textContent).toBe(formatMoney(e.rate!));
    expect(160000 / e.rate!).toBeCloseTo(e.estimateMD!, 9);
  });

  it('carries each quarter’s man-days in the € quarter line', () => {
    s().updateProject(ID, { clientEstimate: 160000 });
    renderTiles();
    const e = expected();
    const item = document.querySelector('.stat-strip__breakdown-item') as HTMLElement;

    expect(item.querySelector('.stat-strip__breakdown-md')!.textContent).toBe(
      `(${formatMD(e.estimateMDByQuarter.get(e.quarters[0]!)!)})`,
    );
  });

  it('gives the Variance’s days the same colour as its euros', () => {
    s().updateProject(ID, { clientEstimate: 1000 }); // far below the staffing
    const value = renderTiles().Variance!.querySelector('.stat-strip__value')!;

    expect(value.className).toContain('stat-strip__value--deficit');
    expect(value.querySelector('.stat-strip__md')!.textContent).toMatch(/^\(-/);
  });

  it('without an Estimate: Actual keeps its days and the ADR still shows', () => {
    const tiles = renderTiles();
    const e = expected();

    expect(md(tiles.Estimate!)).toBeNull();
    expect(md(tiles.Variance!)).toBeNull();
    expect(md(tiles.Actual!)).toBe(`(${formatMD(e.actualMD)})`);
    expect(tiles.ADR!.textContent).toContain(formatMoney(e.rate!));
  });

  it('descoped: no invented days or rate, but the planned days stay', () => {
    s().updateProject(ID, { clientEstimate: 160000, descoped: true });
    const tiles = renderTiles();

    expect(md(tiles.Estimate!)).toBeNull();
    expect(md(tiles.Variance!)).toBeNull();
    expect(md(tiles.Actual!)).toBe(`(${formatMD(expected().actualMD)})`);
    expect(tiles.ADR!.querySelector('.stat-strip__value')!.textContent).toBe('—');
  });
});
