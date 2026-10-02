// Slide a project's whole estimate horizon to a new start month, carrying its
// monthly effort with it.
//
// PICK THE DESTINATION, NOT THE OFFSET. The delta is the arithmetic; "this is
// not starting before January" is the thought. A stepper would make the user do
// the subtraction, and get it wrong across a year boundary — Sep 26 to Jan 27
// is +4, and the two digits that change are both smaller.
//
// The one thing this dialog exists to SHOW rather than do: a Work Order
// assignment is keyed by quarter and the shift deliberately does not move it
// (src/state/slices/projects.ts's `shiftProjectHorizon` argues why). So an
// assignment can end up pointing at a quarter the project no longer spans,
// where it matches no month, attributes nothing, and quietly leaves that work
// in pipeline. That is a euro moving, so it is named here before you confirm
// and never discovered afterwards on the Contract page.

import { useMemo, useState } from 'react';
import type { MonthKey, Project } from '@/domain/types';
import { monthLabel, monthsBetween, quarterKeyOf, shiftMonth } from '@/engine';
import { Button, Modal, Select } from '@/components/ui';
import { useStore } from '@/state/store';
import { useSelectedQuarter } from '@/state/quarter';
import { projectMonths, woLabeller } from '@/derive/project';
import { useData } from '@/state/hooks';
import { announce } from '@/components/announce';

export interface ShiftProjectDialogProps {
  project: Project;
  open: boolean;
  onClose: () => void;
}

/** How far either side of today's start the picker offers, in months. */
const BACK = 12;
const FORWARD = 24;

export function ShiftProjectDialog({ project, open, onClose }: ShiftProjectDialogProps) {
  const shiftProjectHorizon = useStore((s) => s.shiftProjectHorizon);
  const { setSelectedQuarter } = useSelectedQuarter();
  const data = useData();

  const months = useMemo(() => projectMonths(project), [project]);
  const currentStart = months[0];

  // Fresh on every open: the parent mounts this dialog only while it is open.
  const [target, setTarget] = useState<MonthKey>(currentStart ?? '');

  // A window around the CURRENT start rather than around the global horizon:
  // the whole point is to move somewhere the project is not yet, so offering
  // only quarters that already carry data would exclude the answer.
  const options = useMemo(() => {
    if (!currentStart) return [];
    const out: { value: string; label: string }[] = [];
    for (let d = -BACK; d <= FORWARD; d++) {
      const m = shiftMonth(currentStart, d);
      out.push({ value: m, label: `${monthLabel(m)}  ·  ${quarterKeyOf(m)}` });
    }
    return out;
  }, [currentStart]);

  const delta = currentStart && target ? monthsBetween(currentStart, target) : 0;

  const previewMonths = useMemo(() => months.map((m) => shiftMonth(m, delta)), [months, delta]);

  const rangeOf = (list: MonthKey[]) =>
    list.length === 0
      ? '—'
      : list.length === 1
        ? monthLabel(list[0]!)
        : `${monthLabel(list[0]!)} – ${monthLabel(list[list.length - 1]!)}`;

  // The WO assignments that stop matching any of the project's months. Compared
  // as SETS of quarter keys, because a shift that is a whole number of quarters
  // can leave an assignment perfectly valid while moving every month.
  const woTitle = useMemo(() => woLabeller(data.sows), [data.sows]);
  const staleWos = useMemo(() => {
    if (delta === 0) return [];
    const after = new Set(previewMonths.map(quarterKeyOf));
    return Object.entries(project.woByQuarter)
      .filter(([q, code]) => typeof code === 'string' && code.length > 0 && !after.has(q))
      .sort(([a], [b]) => a.localeCompare(b));
  }, [delta, previewMonths, project.woByQuarter]);

  const direction = delta > 0 ? 'later' : 'earlier';
  const magnitude = Math.abs(delta);
  const deltaLabel =
    delta === 0 ? 'No change' : `${magnitude} month${magnitude === 1 ? '' : 's'} ${direction}`;

  const onConfirm = () => {
    const first = shiftProjectHorizon(project.id, delta);
    if (first) {
      const to = quarterKeyOf(first);
      setSelectedQuarter(to); // follow the work, or the card vanishes from view
      announce(
        `${project.name} shifted ${deltaLabel.toLowerCase()}, now starting ${monthLabel(first)}.`,
      );
    }
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Shift project"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" disabled={delta === 0} onClick={onConfirm}>
            Shift
          </Button>
        </>
      }
    >
      <div className="shift-dialog">
        <p className="shift-dialog__lead">
          Move <strong>{project.name}</strong> to a new start month. Roles and monthly effort move
          with it, unchanged.
        </p>

        <div className="shift-dialog__field">
          <span className="shift-dialog__label">New start month</span>
          <Select
            value={target}
            onChange={(v) => setTarget(v as MonthKey)}
            options={options}
            ariaLabel="New start month for this project"
          />
        </div>

        <dl className="shift-dialog__preview">
          <div>
            <dt>Now</dt>
            <dd className="num">{rangeOf(months)}</dd>
          </div>
          <div>
            <dt>After</dt>
            <dd className="num">
              <strong>{rangeOf(previewMonths)}</strong>
            </dd>
          </div>
          <div>
            <dt>Shift</dt>
            <dd className="num">{deltaLabel}</dd>
          </div>
        </dl>

        {staleWos.length > 0 ? (
          <div className="shift-dialog__warn" role="note">
            <p className="shift-dialog__warn-title">
              {staleWos.length === 1
                ? 'One Work Order assignment stops applying'
                : `${staleWos.length} Work Order assignments stop applying`}
            </p>
            <ul className="shift-dialog__warn-list">
              {staleWos.map(([q, code]) => (
                <li key={q}>
                  <span className="num">{q}</span> &rarr; {woTitle(code)}
                </li>
              ))}
            </ul>
            <p className="shift-dialog__warn-body">
              It stays on the project &mdash; contracting work that starts later is your call. But
              it matches none of the new months, so that effort counts as <strong>pipeline</strong>{' '}
              until you reassign it.
            </p>
          </div>
        ) : (
          <p className="shift-dialog__note">
            Work Order assignments and the created date are left alone.
          </p>
        )}
      </div>
    </Modal>
  );
}
