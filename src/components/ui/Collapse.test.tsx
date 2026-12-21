// Collapse: the contract the views rely on. jsdom has no getAnimations, so the
// no-animation path is what runs here: close completes in the same commit.

import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Collapse } from './Collapse';

describe('Collapse', () => {
  it('renders initially open without any entrance state', () => {
    const { container } = render(
      <Collapse open id="c">
        <p>body</p>
      </Collapse>,
    );
    const wrapper = container.querySelector('.ui-collapse');
    expect(wrapper).toHaveAttribute('data-state', 'open');
    expect(wrapper).not.toHaveAttribute('data-state', 'opening');
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('unmounts children when closed (no animation available), keeping the wrapper id', () => {
    const { rerender, container } = render(
      <Collapse open id="c">
        <p>body</p>
      </Collapse>,
    );
    rerender(
      <Collapse open={false} id="c">
        <p>body</p>
      </Collapse>,
    );
    expect(screen.queryByText('body')).toBeNull();
    expect(container.querySelector('#c')).toHaveAttribute('data-state', 'closed');
  });

  it('starts closed with no children and mounts them on open', () => {
    const { rerender } = render(
      <Collapse open={false}>
        <p>body</p>
      </Collapse>,
    );
    expect(screen.queryByText('body')).toBeNull();
    rerender(
      <Collapse open>
        <p>body</p>
      </Collapse>,
    );
    expect(screen.getByText('body')).toBeInTheDocument();
  });

  it('keepMounted keeps children in the DOM, hidden', () => {
    const { rerender, container } = render(
      <Collapse open keepMounted>
        <p>body</p>
      </Collapse>,
    );
    rerender(
      <Collapse open={false} keepMounted>
        <p>body</p>
      </Collapse>,
    );
    expect(screen.getByText('body', { selector: 'p' })).toBeInTheDocument();
    expect(container.querySelector('.ui-collapse__inner')).toHaveAttribute('hidden');
  });

  it('fires onExited after closing, and not on first render', () => {
    const onExited = vi.fn();
    const { rerender } = render(
      <Collapse open={false} onExited={onExited}>
        <p>body</p>
      </Collapse>,
    );
    expect(onExited).not.toHaveBeenCalled();
    rerender(
      <Collapse open onExited={onExited}>
        <p>body</p>
      </Collapse>,
    );
    expect(onExited).not.toHaveBeenCalled();
    rerender(
      <Collapse open={false} onExited={onExited}>
        <p>body</p>
      </Collapse>,
    );
    expect(onExited).toHaveBeenCalledTimes(1);
  });

  describe('where animations exist', () => {
    afterEach(() => {
      vi.useRealTimers();
      // @ts-expect-error test stub removal
      delete Element.prototype.getAnimations;
    });

    it('closes through data-state=closing and unmounts on the backstop timer', () => {
      vi.useFakeTimers();
      Element.prototype.getAnimations = () => [];
      const onExited = vi.fn();
      const { rerender, container } = render(
        <Collapse open onExited={onExited}>
          <p>body</p>
        </Collapse>,
      );
      rerender(
        <Collapse open={false} onExited={onExited}>
          <p>body</p>
        </Collapse>,
      );
      expect(container.querySelector('.ui-collapse')).toHaveAttribute('data-state', 'closing');
      expect(container.querySelector('.ui-collapse__inner')).toHaveAttribute('inert');
      expect(screen.getByText('body')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(screen.queryByText('body')).toBeNull();
      expect(onExited).toHaveBeenCalledTimes(1);
    });

    it('reopening mid-close goes to opening, not closed', () => {
      vi.useFakeTimers();
      Element.prototype.getAnimations = () => [];
      const { rerender, container } = render(
        <Collapse open>
          <p>body</p>
        </Collapse>,
      );
      rerender(
        <Collapse open={false}>
          <p>body</p>
        </Collapse>,
      );
      rerender(
        <Collapse open>
          <p>body</p>
        </Collapse>,
      );
      expect(container.querySelector('.ui-collapse')).toHaveAttribute('data-state', 'opening');
    });
  });
});
