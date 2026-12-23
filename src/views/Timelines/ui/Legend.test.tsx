// The legend draws the two dependency weights the arrows use: strict 2px,
// flexible 1px, with their words; and its colour rows follow the Colour by
// mode (RQ-0006).

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Legend } from './Legend';

afterEach(cleanup);

describe('Legend', () => {
  it('lists a strict and a flexible dependency line with their weights', () => {
    const { container } = render(<Legend inline />);
    expect(screen.getByText(/^Strict dependency: the successor keeps the gap/)).toBeInTheDocument();
    expect(
      screen.getByText(/^Flexible dependency: the successor moves only when/),
    ).toBeInTheDocument();
    const widths = [...container.querySelectorAll<SVGPathElement>('.tl-link__line')].map(
      (p) => p.style.strokeWidth,
    );
    // strict, flexible, then the violated sample.
    expect(widths).toEqual(['2', '1', '1']);
  });

  it('keeps the other rows: bars, milestone, not met, today', () => {
    render(<Legend inline />);
    expect(screen.getByText('Milestone')).toBeInTheDocument();
    expect(screen.getByText('Not met: the successor starts too early')).toBeInTheDocument();
    expect(screen.getByText('Today')).toBeInTheDocument();
  });

  const groups = [
    { name: 'Discovery', color: 'tl-group-3' },
    { name: 'Build', color: null },
  ];
  const colourRows = (c: HTMLElement) =>
    [...c.querySelectorAll<HTMLElement>('.tl-legend__list--colours .tl-legend__row')].map((r) => [
      r.textContent,
      r.dataset.hue,
      r.querySelector('.tl-bar')?.className,
    ]);

  it('Status mode (the default) lists the four status hues in order', () => {
    const { container } = render(<Legend inline groups={groups} />);
    expect(screen.getByText('Colour: status')).toBeInTheDocument();
    expect(colourRows(container)).toEqual([
      ['To start', 'status-todo', 'tl-bar tl-bar--done tl-hue--status-todo'],
      ['In progress', 'status-prog', 'tl-bar tl-bar--done tl-hue--status-prog'],
      ['Completed', 'status-done', 'tl-bar tl-bar--done tl-hue--status-done'],
      ['On hold', 'status-hold', 'tl-bar tl-bar--done tl-hue--status-hold'],
    ]);
  });

  it('Group mode lists each level-1 group by name, slate when it has no colour', () => {
    const { container } = render(<Legend inline mode="group" groups={groups} />);
    expect(screen.getByText('Colour: group')).toBeInTheDocument();
    expect(colourRows(container)).toEqual([
      ['Discovery', 'group-3', 'tl-bar tl-bar--done tl-hue--group-3'],
      ['Build', 'group-8', 'tl-bar tl-bar--done tl-hue--group-8'],
    ]);
  });

  it('None mode has no colour rows, only a note', () => {
    const { container } = render(<Legend inline mode="none" groups={groups} />);
    expect(screen.getByText('Colour: none')).toBeInTheDocument();
    expect(screen.getByText('Every item uses one colour.')).toBeInTheDocument();
    expect(colourRows(container)).toEqual([]);
  });

  it('without shapes (Table layout) keeps Late and the colours, drops the bar rows', () => {
    render(<Legend inline shapes={false} />);
    expect(screen.getByText('Late: past its end date and not completed')).toBeInTheDocument();
    expect(screen.queryByText('Milestone')).toBeNull();
    expect(screen.queryByText('Today')).toBeNull();
    expect(screen.getByText('Completed')).toBeInTheDocument();
  });
});
