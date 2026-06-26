import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataGrid, type DataGridColumn } from './DataGrid';

interface Row {
  id: string;
  name: string;
  q1: number;
  q2: number;
  q3: number;
}

const columns: DataGridColumn[] = [
  { key: 'q1', header: 'Jan', group: 'Q1' },
  { key: 'q2', header: 'Feb', group: 'Q1' },
  { key: 'q3', header: 'Mar', group: 'Q2' },
];

const rows: Row[] = [
  { id: 'r1', name: 'Alice', q1: 10, q2: 20, q3: 30 },
  { id: 'r2', name: 'Bob', q1: 40, q2: 50, q3: 60 },
];

function renderGrid() {
  return render(
    <DataGrid<Row>
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      rowHeader={(r) => r.name}
      renderCell={(r, key) => (
        <span>{String((r as unknown as Record<string, unknown>)[key])}</span>
      )}
    />,
  );
}

describe('DataGrid', () => {
  it('renders one body row per data row', () => {
    renderGrid();
    const bodyRows = screen.getAllByRole('row');
    // header rows + 2 body rows; assert both names present
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(bodyRows.length).toBeGreaterThanOrEqual(2);
  });

  it('renders one column header per column plus the row-header column', () => {
    renderGrid();
    expect(screen.getByText('Jan')).toBeInTheDocument();
    expect(screen.getByText('Feb')).toBeInTheDocument();
    expect(screen.getByText('Mar')).toBeInTheDocument();
  });

  it('renders a group header row spanning contiguous grouped columns', () => {
    renderGrid();
    const q1 = screen.getByText('Q1');
    const q2 = screen.getByText('Q2');
    // Q1 covers Jan + Feb (2 columns), Q2 covers Mar (1 column)
    expect(q1.closest('th')).toHaveAttribute('colspan', '2');
    expect(q2.closest('th')).toHaveAttribute('colspan', '1');
  });

  it('moves the focused cell with arrow keys (roving tabindex)', async () => {
    const user = userEvent.setup();
    renderGrid();

    const cells = screen
      .getAllByRole('gridcell')
      .filter((c) => c.getAttribute('data-row') != null);

    // first data cell focusable initially
    const first = cells.find(
      (c) => c.getAttribute('data-row') === 'r1' && c.getAttribute('data-col') === 'q1',
    )!;
    expect(first).toHaveAttribute('tabindex', '0');

    await user.click(first);
    await user.keyboard('{ArrowRight}');
    const right = cells.find(
      (c) => c.getAttribute('data-row') === 'r1' && c.getAttribute('data-col') === 'q2',
    )!;
    expect(right).toHaveAttribute('tabindex', '0');
    expect(right).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    const down = cells.find(
      (c) => c.getAttribute('data-row') === 'r2' && c.getAttribute('data-col') === 'q2',
    )!;
    expect(down).toHaveFocus();
  });

  it('uses semantic table markup', () => {
    renderGrid();
    expect(screen.getByRole('grid')).toBeInTheDocument();
  });
});
