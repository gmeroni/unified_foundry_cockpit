import { useEffect, useState } from 'react';
import { Button, Modal } from '../../components/ui';
import type { Project, SOW } from '../../domain/types';
import './projects.css';

export interface AddProjectModalProps {
  open: boolean;
  sows: SOW[];
  onClose: () => void;
  onCreate: (input: Omit<Project, 'id'>) => void;
}

/** Default to the current calendar month (UTC, matching the engine). */
function currentMonthKey(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function AddProjectModal({
  open,
  sows,
  onClose,
  onCreate,
}: AddProjectModalProps) {
  const [name, setName] = useState('');
  const [startMonth, setStartMonth] = useState(currentMonthKey());
  const [endMonth, setEndMonth] = useState(currentMonthKey());
  const [sowId, setSowId] = useState<string>('');
  const [priced, setPriced] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // reset the form whenever the modal opens
  useEffect(() => {
    if (open) {
      setName('');
      setStartMonth(currentMonthKey());
      setEndMonth(currentMonthKey());
      setSowId('');
      setPriced(false);
      setError(null);
    }
  }, [open]);

  function submit() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Project name is required.');
      return;
    }
    if (!startMonth || !endMonth) {
      setError('Start and end month are required.');
      return;
    }
    if (endMonth < startMonth) {
      setError('End month cannot precede start month.');
      return;
    }
    onCreate({
      name: trimmed,
      startMonth,
      endMonth,
      sowId: sowId || undefined,
      priced,
    });
    onClose();
  }

  return (
    <Modal
      open={open}
      title="Add project"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit}>
            Add project
          </Button>
        </>
      }
    >
      <div className="pj-form">
        <div className="pj-form__row">
          <label className="pj-form__label" htmlFor="pj-new-name">
            Name
          </label>
          <input
            id="pj-new-name"
            className="pj-input pj-input--block"
            value={name}
            placeholder="e.g. Data Foundation"
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </div>

        <div className="pj-form__grid">
          <div className="pj-form__row">
            <label className="pj-form__label" htmlFor="pj-new-start">
              Start month
            </label>
            <input
              id="pj-new-start"
              type="month"
              className="pj-input pj-input--block"
              value={startMonth}
              onChange={(e) => setStartMonth(e.target.value)}
            />
          </div>
          <div className="pj-form__row">
            <label className="pj-form__label" htmlFor="pj-new-end">
              End month
            </label>
            <input
              id="pj-new-end"
              type="month"
              className="pj-input pj-input--block"
              value={endMonth}
              onChange={(e) => setEndMonth(e.target.value)}
            />
          </div>
        </div>

        <div className="pj-form__row">
          <label className="pj-form__label" htmlFor="pj-new-sow">
            SOW
          </label>
          <select
            id="pj-new-sow"
            className="pj-select pj-input--block"
            value={sowId}
            onChange={(e) => setSowId(e.target.value)}
          >
            <option value="">— none —</option>
            {sows.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <label className="pj-form__check">
          <input
            type="checkbox"
            checked={priced}
            onChange={(e) => setPriced(e.target.checked)}
          />
          Priced (locked into a SOW commitment)
        </label>

        {error && <div className="pj-form__error">{error}</div>}
      </div>
    </Modal>
  );
}

export default AddProjectModal;
