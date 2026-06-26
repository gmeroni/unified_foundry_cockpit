import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PctCell } from './PctCell';

describe('PctCell', () => {
  it('commits 80 on blur', async () => {
    const onCommit = vi.fn();
    render(<PctCell value={0} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, '80');
    await userEvent.tab(); // blur
    expect(onCommit).toHaveBeenCalledWith(80);
  });

  it('does NOT commit 150 (rejected, > 100)', async () => {
    const onCommit = vi.fn();
    render(<PctCell value={50} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, '150');
    await userEvent.tab();
    // Never commit an invalid number; 150 must not be a committed value.
    expect(onCommit).not.toHaveBeenCalledWith(150);
  });

  it('rejects non-numeric input (no commit)', async () => {
    const onCommit = vi.fn();
    render(<PctCell value={20} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, 'abc');
    await userEvent.tab();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('commits on Enter', async () => {
    const onCommit = vi.fn();
    render(<PctCell value={0} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, '40{enter}');
    expect(onCommit).toHaveBeenCalledWith(40);
  });

  it('does not commit a negative value', async () => {
    const onCommit = vi.fn();
    render(<PctCell value={10} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, '-5');
    await userEvent.tab();
    expect(onCommit).not.toHaveBeenCalledWith(-5);
  });
});
