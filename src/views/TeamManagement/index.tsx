import { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState } from '../../components/ui';
import { usePeriod } from '../../components/PeriodProvider';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import { quarterKeyOf, quarterLabel, weeksInQuarter } from '../../engine';
import { AddResourceModal, type AddResourceDraft } from './AddResourceModal';
import { ResourcePanel } from './ResourcePanel';
import { WeeklyGrid } from './WeeklyGrid';
import './TeamManagement.css';

/** Today's calendar month as 'YYYY-MM' (UTC), the fallback quarter anchor. */
function currentMonthKey(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export default function TeamManagement() {
  const data = useData();
  const { selectedQuarterKey, setSelectedQuarterKey } = usePeriod();

  const addResource = useStore((s) => s.addResource);
  const updateResource = useStore((s) => s.updateResource);
  const removeResource = useStore((s) => s.removeResource);
  const setAllocation = useStore((s) => s.setAllocation);

  const [modalOpen, setModalOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // Fall back to today's quarter so the grid always has columns, even empty.
  const fallbackQuarter = useMemo(
    () => quarterKeyOf(currentMonthKey(), data.fiscalConfig),
    [data.fiscalConfig],
  );

  useEffect(() => {
    if (selectedQuarterKey === null) setSelectedQuarterKey(fallbackQuarter);
  }, [selectedQuarterKey, fallbackQuarter, setSelectedQuarterKey]);

  const quarter = selectedQuarterKey ?? fallbackQuarter;

  const weeks = useMemo(
    () => weeksInQuarter(quarter, data.fiscalConfig),
    [quarter, data.fiscalConfig],
  );

  const handleAdd = (draft: AddResourceDraft) => {
    addResource({
      name: draft.name,
      skillProfileId: draft.skillProfileId,
      resourceClass: draft.resourceClass,
      active: true,
    });
    setModalOpen(false);
  };

  const handleRemove = (id: string) => {
    const { softDeleted } = removeResource(id);
    setNote(
      softDeleted
        ? 'Resource off-boarded — its allocation history was kept.'
        : null,
    );
  };

  const hasResources = data.resources.length > 0;

  return (
    <section className="tm">
      <header className="tm__head">
        <h2>Team Management</h2>
        <span className="tm__quarter">
          {quarterLabel(quarter, data.fiscalConfig)}
        </span>
      </header>

      {note && (
        <div className="tm__note" role="status">
          {note}
        </div>
      )}

      {hasResources ? (
        <div className="tm__panes">
          <ResourcePanel
            resources={data.resources}
            skillProfiles={data.skillProfiles}
            onAdd={() => setModalOpen(true)}
            onToggleActive={(id, active) => updateResource(id, { active })}
            onRemove={handleRemove}
          />
          <div className="tm__grid">
            <WeeklyGrid
              resources={data.resources}
              allocations={data.allocations}
              weeks={weeks}
              onCommit={setAllocation}
            />
          </div>
        </div>
      ) : (
        <EmptyState
          title="No resources yet"
          description="Add your first resource to start planning weekly allocations across the quarter."
          action={
            <Button variant="primary" onClick={() => setModalOpen(true)}>
              Add resource
            </Button>
          }
        />
      )}

      <AddResourceModal
        open={modalOpen}
        skillProfiles={data.skillProfiles}
        onClose={() => setModalOpen(false)}
        onSubmit={handleAdd}
      />
    </section>
  );
}
