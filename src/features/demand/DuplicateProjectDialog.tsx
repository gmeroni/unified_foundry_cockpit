// DuplicateProjectDialog — a small tile to copy a project's estimate into a
// chosen quarter. The copy keeps the roles + monthly FTE (shifted so the source's
// first quarter lands on the target), but by default has its funding split OFF
// and every quarter as pipeline (no WO). On confirm it jumps the view to the
// target quarter so the freshly-created copy is visible.

import { useMemo, useState } from 'react';
import type { Project } from '@/domain/types';
import { monthLabel, monthShiftToQuarter, quarterKeyOf, quarterMonths, nextMonth } from '@/engine';
import { Button, Modal, Select } from '@/components/ui';
import { useStore } from '@/state/store';
import { useSelectedQuarter } from '@/state/quarter';
import { projectMonths, projectQuarters } from '@/derive/project';

export interface DuplicateProjectDialogProps {
  project: Project;
  open: boolean;
  onClose: () => void;
}

export function DuplicateProjectDialog({ project, open, onClose }: DuplicateProjectDialogProps) {
  const duplicateProject = useStore((s) => s.duplicateProject);
  const { availableQuarters, setSelectedQuarter } = useSelectedQuarter();

  const sourceQuarters = useMemo(() => projectQuarters(project), [project]);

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

  // Fresh on every open: the parent mounts this dialog only while it is open.
  const [target, setTarget] = useState(defaultTarget);

  const options = useMemo(
    () => availableQuarters.map((q) => ({ value: q, label: q })),
    [availableQuarters],
  );

  // Preview the copy's resulting month horizon for the chosen target — the SAME
  // shift the store's duplicateProject applies, so the preview can't diverge.
  const previewMonths = useMemo(() => {
    if (project.estimateMonths.length === 0) return [];
    const shiftMonth = monthShiftToQuarter(project.estimateMonths, target);
    return projectMonths(project).map(shiftMonth);
  }, [project, target]);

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
          <Button variant="secondary" size="sm" onClick={onClose}>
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
          Copy <strong>{project.name}</strong> — its roles and monthly effort — into another
          quarter.
        </p>

        <div className="dup-dialog__field">
          <span className="dup-dialog__label">Copy into quarter</span>
          <Select
            value={target}
            onChange={setTarget}
            options={options}
            ariaLabel="Target quarter for the duplicate"
          />
        </div>

        <p className="dup-dialog__preview num">
          New horizon: <strong>{previewLabel}</strong>
        </p>

        <p className="dup-dialog__note">
          The copy keeps the <strong>same name</strong>, starts with its{' '}
          <strong>funding split off</strong> and every quarter as <strong>pipeline</strong> (no Work
          Order) — its quarters, WO and funding are what tell the two apart.
        </p>
      </div>
    </Modal>
  );
}

export default DuplicateProjectDialog;
