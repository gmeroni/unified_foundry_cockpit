// Per-WO contract value table. Computed values are read-only; the Override
// column writes through to state.sows[].overrideValue, including clearing
// it back to null (empty input) so the effective value reverts to computed.
//
// NOTE: FteCell (src/components/cells/FteCell.tsx) is the shared numeric-cell
// primitive, but its blur/Enter commit treats an unparsable/empty draft as
// "revert" — it never calls onCommit(null), so it cannot express "clear the
// override". A small local controlled <input type="number"> is used instead
// so clearing actually reaches updateSow(code, { overrideValue: null }).

import { useMemo, useState } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import {
  fiscalYearLabel,
  fiscalYearOf,
  orderedFiscalYears,
  orderedQuarters,
  type SowEffective,
} from '../../engine/index';
import { formatMoney } from '../../lib/format';
import { MoneyInput, Select } from '../../components/ui';
import { useCost, useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import './SowTable.css';

const FY_ALL = 'all';

interface OverrideInputProps {
  code: string;
  value: number | null;
  placeholder: number;
  onCommit: (code: string, next: number | null) => void;
}

function OverrideInput({ code, value, placeholder, onCommit }: OverrideInputProps) {
  return (
    <MoneyInput
      value={value}
      onCommit={(next) => onCommit(code, next)}
      clearable
      placeholder={formatMoney(placeholder)}
      ariaLabel={`Override contract value for ${code}`}
      className="cell-fte cell-input sow-override-input"
    />
  );
}

export function SowTable() {
  const data = useData();
  const cost = useCost();
  const updateSow = useStore((s) => s.updateSow);

  const sowLabelByCode = useMemo(
    () => new Map(data.sows.map((s) => [s.code, s.label])),
    [data.sows],
  );

  // # Projects per WO: a project counts against a WO if ANY of its contracted
  // quarters point to that code (a project can span two WOs across quarters).
  const projectCountByCode = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of data.projects) {
      if (p.descoped) continue;
      const codes = new Set(Object.values(p.woByQuarter).filter((c) => c.length > 0));
      for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return counts;
  }, [data.projects]);

  // Rows in the sheet's declared order (Sow.order), not sowComputed's
  // insertion order.
  const sowOrder = useMemo(() => new Map(data.sows.map((s) => [s.code, s.order])), [data.sows]);
  const orderedRows = useMemo(
    () =>
      [...cost.sowEffective].sort(
        (a, b) => (sowOrder.get(a.code) ?? 0) - (sowOrder.get(b.code) ?? 0),
      ),
    [cost.sowEffective, sowOrder],
  );

  // Data-integrity note: a project can reference a WO code in woByQuarter
  // that isn't (or no longer is) in state.sows. The engine still tallies
  // that money in sowComputed, but it's invisible in sowEffective (which
  // only iterates state.sows) and therefore excluded from contractedValue —
  // worth flagging rather than letting it silently vanish from the total.
  const orphanWos = useMemo(() => {
    const known = new Set(data.sows.map((s) => s.code));
    const out: { code: string; amount: number }[] = [];
    for (const [code, amount] of cost.sowComputed) {
      if (!known.has(code) && amount !== 0) out.push({ code, amount });
    }
    return out;
  }, [data.sows, cost.sowComputed]);
  const orphanTotal = useMemo(
    () => orphanWos.reduce((sum, o) => sum + o.amount, 0),
    [orphanWos],
  );

  // Fiscal-Year filter: FY == calendar year, derived from the estimate horizon.
  const fiscalYears = useMemo(
    () => orderedFiscalYears(orderedQuarters(data.estimateMonths)),
    [data.estimateMonths],
  );
  const [fyFilter, setFyFilter] = useState<string>(FY_ALL);
  const selectedFy = fyFilter === FY_ALL ? null : Number(fyFilter);

  const fyOptions = useMemo(
    () => [
      { value: FY_ALL, label: 'All' },
      ...fiscalYears.map((fy) => ({ value: String(fy), label: fiscalYearLabel(fy) })),
    ],
    [fiscalYears],
  );

  // Per-WO membership + Σ value for the selected FY, read straight off
  // cost.sowByQuarter so it stays correct even for orphan/edge quarters.
  const fyMembership = useMemo(() => {
    if (selectedFy === null) return null;
    const inFy = new Set<string>();
    const sumByCode = new Map<string, number>();
    for (const [code, byQuarter] of cost.sowByQuarter) {
      let sum = 0;
      let nonZero = false;
      for (const [q, amount] of byQuarter) {
        if (fiscalYearOf(q) !== selectedFy) continue;
        sum += amount;
        if (amount !== 0) nonZero = true;
      }
      sumByCode.set(code, sum);
      if (nonZero) inFy.add(code);
    }
    return { inFy, sumByCode };
  }, [selectedFy, cost.sowByQuarter]);

  const visibleRows = useMemo(
    () => (fyMembership === null ? orderedRows : orderedRows.filter((r) => fyMembership.inFy.has(r.code))),
    [orderedRows, fyMembership],
  );

  const columns: DataGridColumn<SowEffective>[] = [
    {
      key: 'code',
      header: 'WO',
      sticky: true,
      width: '96px',
      render: (row) => {
        const label = sowLabelByCode.get(row.code);
        return (
          <span className="sow-code-cell">
            <span className="sow-code-cell__code">{row.code}</span>
            {label && <span className="sow-code-cell__label">{label}</span>}
          </span>
        );
      },
    },
    {
      key: 'count',
      header: '# Projects',
      align: 'right',
      width: '76px',
      render: (row) => projectCountByCode.get(row.code) ?? 0,
    },
    {
      key: 'computed',
      header: 'Computed',
      align: 'right',
      width: '110px',
      render: (row) => {
        const fySum = fyMembership?.sumByCode.get(row.code) ?? 0;
        return (
          <span className="sow-computed-cell">
            <span className="sow-computed-cell__value">{formatMoney(row.computed)}</span>
            {selectedFy !== null && (
              <span className="sow-computed-cell__fy num">
                {fiscalYearLabel(selectedFy)}: {formatMoney(fySum)}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: 'override',
      header: 'Override (€)',
      align: 'right',
      width: '116px',
      render: (row) => (
        <OverrideInput
          code={row.code}
          value={row.override}
          placeholder={row.computed}
          onCommit={(code, next) => updateSow(code, { overrideValue: next })}
        />
      ),
    },
    {
      key: 'effective',
      header: 'Effective',
      align: 'right',
      width: '128px',
      render: (row) => {
        const overridden = row.override !== null && row.override !== row.computed;
        return (
          <span className="sow-effective-cell">
            <span className={'sow-effective' + (overridden ? ' sow-effective--overridden' : '')}>
              {formatMoney(row.effective)}
            </span>
            {row.credit > 0 && (
              <span
                className="sow-effective-cell__credit num"
                title="Credit applied from a descoped project's client Estimate"
              >
                incl. −{formatMoney(row.credit)} credit
              </span>
            )}
          </span>
        );
      },
    },
  ];

  return (
    <div className="sow-table glass">
      <div className="sow-table__head">
        <h2 className="sow-table__title">Work Orders</h2>
        <div className="sow-fy-filter">
          <span className="sow-fy-filter__label">FY</span>
          <Select
            size="sm"
            value={fyFilter}
            onChange={setFyFilter}
            options={fyOptions}
            ariaLabel="Filter Work Orders by fiscal year"
          />
        </div>
      </div>
      <DataGrid<SowEffective>
        columns={columns}
        rows={visibleRows}
        rowKey={(row) => row.code}
        caption="Per-WO contract value: computed from contracted project cost, override wins when set."
        emptyTitle="No Work Orders in this fiscal year"
        emptyHint="Pick a different FY, or All, to see the full list."
      />
      {orphanWos.length > 0 && (
        <p className="sow-orphan-note">
          <strong>{orphanWos.length}</strong> WO code{orphanWos.length === 1 ? '' : 's'} referenced by a
          project but not in the WO list (
          <span className="num">{orphanWos.map((o) => o.code).join(', ')}</span>) —{' '}
          <span className="num">{formatMoney(orphanTotal)}</span> excluded from Contracted above.
        </p>
      )}
    </div>
  );
}

export default SowTable;
