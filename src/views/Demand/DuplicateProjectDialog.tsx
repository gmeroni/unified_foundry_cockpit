// DuplicateProjectDialog — a small tile to copy a project's estimate into a
// chosen quarter. The copy keeps the roles + monthly FTE (shifted so the source's
// first quarter lands on the target), but by default has its funding split OFF
// and every quarter as pipeline (no WO). On confirm it jumps the view to the
// target quarter so the freshly-created copy is visible.

import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../../domain/types';
import {
  monthLabel,
  monthShiftToQuarter,
  orderedQuarters,
  quarterKeyOf,
  quarterMonths,
  nextMonth,
} from '../../engine/index';
import { Button, Modal, Select } from '../../components/ui';
import { useStore } from '../../state/store';
import { useSelectedQuarter } from '../../state/quarter';

export interface DuplicateProjectDialogProps {
  project: Project;
  open: boolean;
  onClose: () => void;
}

export function DuplicateProjectDialog({ project, open, onClose }: DuplicateProjectDialogProps) {
  const duplicateProject = useStore((s) => s.duplicateProject);
  const { availableQuarters, setSelectedQuarter } = useSelectedQuarter();

  const sourceQuarters = useMemo(
    () => orderedQuarters(project.estimateMonths),
    [project.estimateMonths],
  );

  // Default target = the quarter right after the source's last quarter (so the
  // copy naturally follows the original), clamped to the offered list.
  const defaultTarget = useMemo(() => {
    const last = sourceQuarters.at(-1);
    if (last) {
      const afterLast = quarterKeyOf(nextMonth(quarterMonths(last)[2]));
      if (availableQuarters.includes(afterLast)) return afterLast;
    }
    const first = sourceQuarters[0];
    if (first && availableQuarters.includes(first)) return first;
    return availableQuarters[0] ?? first ?? 'Q3.26';
  }, [sourceQuarters, availableQuarters]);

  const [target, setTarget] = useState(defaultTarget);
  // Reset to the computed default each time the tile opens.
  useEffect(() => {
    if (open) setTarget(defaultTarget);
  }, [open, defaultTarget]);

  const options = useMemo(
    () => availableQuarters.map((q) => ({ value: q, label: q })),
    [availableQuarters],
  );

  // Preview the copy's resulting month horizon for the chosen target — the SAME
  // shift the store's duplicateProject applies, so the preview can't diverge.
  const previewMonths = useMemo(() => {
    if (project.estimateMonths.length === 0) return [];
    const shiftMonth = monthShiftToQuarter(project.estimateMonths, target);
    return [...project.estimateMonths].sort().map(shiftMonth);
  }, [project.estimateMonths, target]);

  const previewLabel =
    previewMonths.length > 0
      ? `${monthLabel(previewMonths[0])} – ${monthLabel(previewMonths[previewMonths.length - 1])}`
      : '—';

  const onConfirm = () => {
    const copy = duplicateProject(project.id, target);
    if (copy) setSelectedQuarter(target); // jump so the new card is in view
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Duplicate project"
      footer={
        <>
          <Button variant="subtle" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={onConfirm}>
            Duplicate
          </Button>
        </>
      }
    >
      <div className="dup-dialog">
        <p className="dup-dialog__lead">
          Copy <strong>{project.name}</strong> — its roles and monthly effort — into another quarter.
        </p>

        <label className="dup-dialog__field">
          <span className="dup-dialog__label">Copy into quarter</span>
          <Select
            value={target}
            onChange={setTarget}
            options={options}
            ariaLabel="Target quarter for the duplicate"
          />
        </label>

        <p className="dup-dialog__preview num">
          New horizon: <strong>{previewLabel}</strong>
        </p>

        <p className="dup-dialog__note">
          The copy starts with its <strong>funding split off</strong> and every quarter as{' '}
          <strong>pipeline</strong> (no Work Order) — assign WOs and funding as needed afterwards.
        </p>
      </div>
    </Modal>
  );
}

export default DuplicateProjectDialog;
