// Delivery Monitor's settings frame: the shared "Planning settings" h1, the eyebrow
// that says which half this is, and the route's children (tabs, then the panel)
// in the measured column the panel's sheet expects.

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PlansSettings } from './index';

afterEach(cleanup);

describe('PlansSettings', () => {
  it('titles the page Planning settings and names Delivery Monitor above it', () => {
    render(
      <PlansSettings>
        <section id="devops-conversion">panel</section>
      </PlansSettings>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Planning settings');
    expect(screen.getByText('Delivery Monitor')).toBeInTheDocument();
  });

  it('puts what the route composes in the measured column, in order', () => {
    const { container } = render(
      <PlansSettings>
        <nav aria-label="Planning settings">tabs</nav>
        <section id="devops-conversion">panel</section>
      </PlansSettings>,
    );
    const col = container.querySelector('.meas.data-col');
    expect([...(col?.children ?? [])].map((c) => c.tagName)).toEqual(['NAV', 'SECTION']);
  });
});
