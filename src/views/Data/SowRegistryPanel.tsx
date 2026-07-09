// SOW Registry admin panel: rename labels, reorder, add, and remove (with
// confirmation) Statements of Work. Codes are immutable once created.

import { useEffect, useMemo, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { Sow } from '../../domain/types';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Button, ChevronIcon, ConfirmDialog } from '../../components/ui';

interface SowRowProps {
  sow: Sow;
  isFirst: boolean;
  isLast: boolean;
  onMove: (code: string, dir: -1 | 1) => void;
  onRequestRemove: (code: string) => void;
}

function SowRow({ sow, isFirst, isLast, onMove, onRequestRemove }: SowRowProps) {
  const updateSow = useStore((s) => s.updateSow);
  const [draft, setDraft] = useState(sow.label ?? '');

  useEffect(() => setDraft(sow.label ?? ''), [sow.label]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed !== (sow.label ?? '')) {
      updateSow(sow.code, { label: trimmed.length > 0 ? trimmed : undefined });
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  };

  return (
    <li className="data-row">
      <span className="chip data-row__code">{sow.code}</span>
      <input
        className="data-input data-input--inline data-row__name"
        placeholder="Label"
        value={draft}
        onChange={(e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={handleKeyDown}
        aria-label={`Label for ${sow.code}`}
      />
      <div className="data-row__actions">
        <Button
          variant="icon"
          onClick={() => onMove(sow.code, -1)}
          disabled={isFirst}
          aria-label={`Move ${sow.code} up`}
        >
          <ChevronIcon dir="up" />
        </Button>
        <Button
          variant="icon"
          onClick={() => onMove(sow.code, 1)}
          disabled={isLast}
          aria-label={`Move ${sow.code} down`}
        >
          <ChevronIcon dir="down" />
        </Button>
        <Button variant="danger-ghost" size="sm" onClick={() => onRequestRemove(sow.code)}>
          Remove
        </Button>
      </div>
    </li>
  );
}

export function SowRegistryPanel() {
  const sows = useData().sows;
  const ordered = useMemo(() => [...sows].sort((a, b) => a.order - b.order), [sows]);
  const reorderSows = useStore((s) => s.reorderSows);
  const addSow = useStore((s) => s.addSow);
  const removeSow = useStore((s) => s.removeSow);

  const [newCode, setNewCode] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);

  const handleMove = (code: string, dir: -1 | 1) => {
    const codes = ordered.map((s) => s.code);
    const index = codes.indexOf(code);
    const target = index + dir;
    if (target < 0 || target >= codes.length) return;
    [codes[index], codes[target]] = [codes[target], codes[index]];
    reorderSows(codes);
  };

  const handleAdd = () => {
    const code = newCode.trim();
    if (code.length === 0) return;
    const label = newLabel.trim();
    addSow(code, label.length > 0 ? label : undefined);
    setNewCode('');
    setNewLabel('');
  };

  const confirmRemove = () => {
    if (pendingRemove) removeSow(pendingRemove);
    setPendingRemove(null);
  };

  return (
    <section className="card glass data-panel">
      <h2 className="data-panel__heading">SOW Registry</h2>
      <p className="data-panel__hint">
        Statements of Work group projects for contract-value roll-ups. A
        SOW&apos;s value is the sum of its priced projects unless overridden.
      </p>
      <ul className="data-list">
        {ordered.map((sow, i) => (
          <SowRow
            key={sow.code}
            sow={sow}
            isFirst={i === 0}
            isLast={i === ordered.length - 1}
            onMove={handleMove}
            onRequestRemove={setPendingRemove}
          />
        ))}
      </ul>
      <div className="data-add-row">
        <input
          className="data-input data-input--code"
          placeholder="Code (e.g. WO07)"
          value={newCode}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setNewCode(e.target.value)}
        />
        <input
          className="data-input"
          placeholder="Label (optional)"
          value={newLabel}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setNewLabel(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') handleAdd();
          }}
        />
        <Button variant="primary" size="sm" onClick={handleAdd}>
          Add SOW
        </Button>
      </div>
      <ConfirmDialog
        open={pendingRemove !== null}
        title="Remove SOW"
        message={`Remove ${pendingRemove ?? ''}? The registry entry is deleted; projects keep their SOW code as plain text.`}
        confirmLabel="Remove"
        danger
        onConfirm={confirmRemove}
        onCancel={() => setPendingRemove(null)}
      />
    </section>
  );
}

export default SowRegistryPanel;
