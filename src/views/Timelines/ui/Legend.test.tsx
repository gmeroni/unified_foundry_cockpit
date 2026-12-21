// The legend draws the two dependency weights the arrows use: strict 2px,
// flexible 1px, with their words.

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
});
