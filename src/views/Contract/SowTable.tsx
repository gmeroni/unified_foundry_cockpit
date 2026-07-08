// Per-WO contract value table. Computed values are read-only; the Override
// column writes through to state.sows[].overrideValue, including clearing
// it back to null (empty input) so the effective value reverts to computed.
//
// NOTE: FteCell (src/components/cells/FteCell.tsx) is the shared numeric-cell
// primitive, but its blur/Enter commit treats an unparsable/empty draft as
// "revert" — it never calls onCommit(null), so it cannot express "clear the
// override". A small local controlled <input type="number"> is used instead
// so clearing actually reaches updateSow(code, { overrideValue: null }).

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { DataGrid, type DataGridColumn } from '../../components/DataGrid';
import { orderedQuarters, type SowEffective } from '../../engine/index';
import { formatMoney } from '../../lib/format';
import { useCost, useData } from '../../state/hooks';
import { useStore } from '../../state/store';

interface OverrideInputProps {
  code: string;
  value: number | null;
  placeholder: number;
  onCommit: (code: string, next: number | null) => void;
}

function format(n: number): string {
  return Number.isFinite(n) ? String(n) : '';
}

function OverrideInput({ code, value, placeholder, onCommit }: OverrideInputProps) {
  const [draft, setDraft] = useState(() => (value === null ? '' : format(value)));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(value === null ? '' : format(value));
  }, [value]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed === '') {
      if (value !== null) onCommit(code, null);
      return;
    }
    const parsed = Number.parseFloat(trimmed);
    if (Number.isNaN(parsed)) {
      setDraft(value === null ? '' : format(value));
      return;
    }
    const clamped = Math.max(0, parsed);
    setDraft(format(clamped));
    if (clamped !== value) onCommit(code, clamped);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      inputRef.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setDraft(value === null ? '' : format(value));
      inputRef.current?.blur();
    }
  };

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      className="cell-fte cell-input sow-override-input"
      value={draft}
      placeholder={String(Math.round(placeholder))}
      aria-label={`Override contract value for ${code}`}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={commit}
      onKeyDown={handleKeyDown}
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

  // Per-quarter split columns only earn their place once the estimate
  // horizon actually spans more than one calendar quarter (Q4+ added) — with
  // a Q3-only horizon a quarter column would just repeat "Computed".
  const quarterKeys = useMemo(() => orderedQuarters(data.estimateMonths), [data.estimateMonths]);
  const showQuarterSplit = quarterKeys.length > 1;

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

  const columns: DataGridColumn<SowEffective>[] = [
    {
      key: 'code',
      header: 'WO',
      sticky: true,
      width: '110px',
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
      width: '100px',
      render: (row) => projectCountByCode.get(row.code) ?? 0,
    },
    ...(showQuarterSplit
      ? quarterKeys.map(
          (quarterKey): DataGridColumn<SowEffective> => ({
            key: `q-${quarterKey}`,
            header: quarterKey,
            align: 'right',
            width: '100px',
            className: 'dg-col--summary',
            render: (row) => formatMoney(cost.sowByQuarter.get(row.code)?.get(quarterKey) ?? 0),
          }),
        )
      : []),
    {
      key: 'computed',
      header: showQuarterSplit ? 'Computed (total)' : 'Computed',
      align: 'right',
      width: '120px',
      render: (row) => formatMoney(row.computed),
    },
    {
      key: 'override',
      header: 'Override (€)',
      align: 'right',
      width: '130px',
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
      width: '130px',
      render: (row) => {
        const overridden = row.override !== null && row.override !== row.computed;
        return (
          <span className={'sow-effective' + (overridden ? ' sow-effective--overridden' : '')}>
            {formatMoney(row.effective)}
          </span>
        );
      },
    },
  ];

  return (
    <div className="sow-table">
      <DataGrid<SowEffective>
        columns={columns}
        rows={orderedRows}
        rowKey={(row) => row.code}
        caption="Per-WO contract value: computed from contracted project cost, override wins when set."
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
