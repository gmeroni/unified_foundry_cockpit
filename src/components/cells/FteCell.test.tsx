import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FteCell } from './FteCell';

describe('FteCell', () => {
  it('commits 2.5 (fractional allowed)', async () => {
    const onCommit = vi.fn();
    render(<FteCell value={0} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, '2.5');
    await userEvent.tab();
    expect(onCommit).toHaveBeenCalledWith(2.5);
  });

  it('rejects -1 (no negative commit)', async () => {
    const onCommit = vi.fn();
    render(<FteCell value={1} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, '-1');
    await userEvent.tab();
    expect(onCommit).not.toHaveBeenCalledWith(-1);
  });

  it('rejects non-numeric (no commit)', async () => {
    const onCommit = vi.fn();
    render(<FteCell value={3} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, 'xyz');
    await userEvent.tab();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('commits on Enter', async () => {
    const onCommit = vi.fn();
    render(<FteCell value={0} onCommit={onCommit} />);
    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, '1.25{enter}');
    expect(onCommit).toHaveBeenCalledWith(1.25);
  });
});
