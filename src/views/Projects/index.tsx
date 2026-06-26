import { useMemo, useState } from 'react';
import { Button, EmptyState } from '../../components/ui';
import { useData } from '../../state/hooks';
import { useStore } from '../../state/store';
import type { Project } from '../../domain/types';
import { AddProjectModal } from './AddProjectModal';
import { ProjectRegister } from './ProjectRegister';
import { SowManager } from './SowManager';
import './projects.css';

type PricedFilter = 'all' | 'priced' | 'unpriced';

export default function Projects() {
  const data = useData();
  const addProject = useStore((s) => s.addProject);

  const [addOpen, setAddOpen] = useState(false);
  const [sowFilter, setSowFilter] = useState<string>('all');
  const [pricedFilter, setPricedFilter] = useState<PricedFilter>('all');

  const visible = useMemo<Project[]>(() => {
    return data.projects.filter((p) => {
      if (sowFilter === 'none' && p.sowId) return false;
      if (sowFilter !== 'all' && sowFilter !== 'none' && p.sowId !== sowFilter)
        return false;
      if (pricedFilter === 'priced' && !p.priced) return false;
      if (pricedFilter === 'unpriced' && p.priced) return false;
      return true;
    });
  }, [data.projects, sowFilter, pricedFilter]);

  const hasProjects = data.projects.length > 0;

  return (
    <section className="pj">
      <div className="pj__head">
        <div>
          <h2 className="pj__title">Projects &amp; SOW</h2>
          <p className="pj__subtitle">
            Project register and statements of work. Totals roll up demand
            across each project&apos;s quarter span.
          </p>
        </div>
        <Button variant="primary" onClick={() => setAddOpen(true)}>
          Add project
        </Button>
      </div>

      {hasProjects ? (
        <>
          <div className="pj__filters">
            <div className="pj__field">
              <label className="pj__field-label" htmlFor="pj-filter-sow">
                SOW
              </label>
              <select
                id="pj-filter-sow"
                className="pj-select"
                value={sowFilter}
                onChange={(e) => setSowFilter(e.target.value)}
              >
                <option value="all">All SOWs</option>
                <option value="none">— none —</option>
                {data.sows.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="pj__field">
              <label className="pj__field-label" htmlFor="pj-filter-priced">
                Pricing
              </label>
              <select
                id="pj-filter-priced"
                className="pj-select"
                value={pricedFilter}
                onChange={(e) =>
                  setPricedFilter(e.target.value as PricedFilter)
                }
              >
                <option value="all">All</option>
                <option value="priced">Priced</option>
                <option value="unpriced">Unpriced</option>
              </select>
            </div>

            <div className="pj__filter-spacer" />

            <div className="pj__count" aria-live="polite">
              {visible.length} of {data.projects.length} project
              {data.projects.length === 1 ? '' : 's'}
            </div>
          </div>

          {visible.length === 0 ? (
            <EmptyState
              title="No projects match these filters"
              description="Adjust the SOW or pricing filter to see more."
            />
          ) : (
            <ProjectRegister projects={visible} sows={data.sows} data={data} />
          )}
        </>
      ) : (
        <EmptyState
          title="No projects yet"
          description="Add your first project to start building the demand plan."
          action={
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              Add project
            </Button>
          }
        />
      )}

      <SowManager sows={data.sows} />

      <AddProjectModal
        open={addOpen}
        sows={data.sows}
        onClose={() => setAddOpen(false)}
        onCreate={(input) => addProject(input)}
      />
    </section>
  );
}
