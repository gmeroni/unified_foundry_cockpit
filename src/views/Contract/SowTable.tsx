// Per-WO contract value table (official basis). The "Estimate" column is the
// Σ client Estimate of the WO's contracted project-quarters (via
// useOfficialContract — NOT the internal FTE×rate Actual). A descoped credit
// reduces that Estimate. The Override wins when set; Effective = override ??
// (estimate − credit). The Override column writes state.sows[].overrideValue
// (clearing it reverts to the estimate).

import { useMemo, useState } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import {
  fiscalYearLabel,
  fiscalYearOf,
  orderedFiscalYears,
  orderedQuarters,
} from '../../engine/index';
import { formatMoney } from '../../lib/format';
import { MoneyInput, Select } from '../../components/ui';
import { useCost, useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import { useOfficialContract, type OfficialSow } from './contractOfficial';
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
  const official = useOfficialContract();
  const updateSow = useStore((s) => s.updateSow);

  // Data-integrity note: a project can reference a WO code in woByQuarter that
  // isn't in state.sows. The engine still tallies that (Actual) money in
  // sowComputed, but it's invisible in the official rows (which iterate
  // state.sows) — worth flagging rather than letting it silently vanish.
  const orphanWos = useMemo(() => {
    const known = new Set(data.sows.map((s) => s.code));
    const out: { code: string; amount: number }[] = [];
    for (const [code, amount] of cost.sowComputed) {
      if (!known.has(code) && amount !== 0) out.push({ code, amount });
    }
    return out;
  }, [data.sows, cost.sowComputed]);
  const orphanTotal = useMemo(() => orphanWos.reduce((sum, o) => sum + o.amount, 0), [orphanWos]);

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

  // Per-WO Estimate sum for the selected FY (from official estByQuarter).
  const fyMembership = useMemo(() => {
    if (selectedFy === null) return null;
    const inFy = new Set<string>();
    const sumByCode = new Map<string, number>();
    for (const s of official.sows) {
      let sum = 0;
      let nonZero = false;
      for (const [q, amount] of s.estByQuarter) {
        if (fiscalYearOf(q) !== selectedFy) continue;
        sum += amount;
        if (amount !== 0) nonZero = true;
      }
      sumByCode.set(s.code, sum);
      if (nonZero) inFy.add(s.code);
    }
    return { inFy, sumByCode };
  }, [selectedFy, official.sows]);

  const visibleRows = useMemo(
    () =>
      fyMembership === null
        ? official.sows
        : official.sows.filter((r) => fyMembership.inFy.has(r.code)),
    [official.sows, fyMembership],
  );

  const columns: DataGridColumn<OfficialSow>[] = [
    {
      key: 'code',
      header: 'WO',
      sticky: true,
      width: '96px',
      render: (row) => (
        <span className="sow-code-cell">
          <span className="sow-code-cell__code">{row.code}</span>
          {row.label && <span className="sow-code-cell__label">{row.label}</span>}
        </span>
      ),
    },
    {
      key: 'count',
      header: '# Projects',
      align: 'right',
      width: '76px',
      render: (row) => row.projectCount,
    },
    {
      key: 'estimate',
      header: 'Estimate',
      align: 'right',
      width: '124px',
      render: (row) => {
        const fySum = fyMembership?.sumByCode.get(row.code) ?? 0;
        return (
          <span className="sow-computed-cell">
            <span className="sow-computed-cell__value">{formatMoney(row.estimateComputed)}</span>
            {selectedFy !== null && (
              <span className="sow-computed-cell__fy num">
                {fiscalYearLabel(selectedFy)}: {formatMoney(fySum)}
              </span>
            )}
            {row.credit > 0 && (
              <span
                className="sow-computed-cell__fy num"
                title="Credit applied from a descoped project's client Estimate"
              >
                incl. −{formatMoney(row.credit)} credit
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
          placeholder={row.estimateComputed}
          onCommit={(code, next) => updateSow(code, { overrideValue: next })}
        />
      ),
    },
    {
      key: 'effective',
      header: 'Effective',
      align: 'right',
      width: '120px',
      render: (row) => {
        const overridden = row.override !== null && row.override !== row.estimateComputed - row.credit;
        return (
          <span className="sow-effective-cell">
            <span className={'sow-effective' + (overridden ? ' sow-effective--overridden' : '')}>
              {formatMoney(row.effective)}
            </span>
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
      <DataGrid<OfficialSow>
        columns={columns}
        rows={visibleRows}
        rowKey={(row) => row.code}
        caption="Per-WO contract value: Σ client Estimate of contracted work, less any descoped credit; override wins when set."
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
