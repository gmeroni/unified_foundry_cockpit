'use client';

// /scenarios: every what-if scenario, and the form that copies the live plan
// into a new one.
//
// SHARED, SO EVERY ROW SAYS WHOSE IT IS. Scenarios live on the server
// (migration 0022) and everyone with Quotations View sees all of them; a list
// that did not say who made each one and when would be a list of strangers'
// drafts. Names come from app_user at read time, never copied.
//
// CREATE IS ON THE PAGE, NOT IN A DIALOG. Two fields and a button need no
// protected focus (DESIGN.md has no rule for it; impeccable's floor does: a
// modal for a task that needs no interruption is a default to refuse).

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useState } from 'react';
import { Banner, Button, EmptyState, Field, SectionHead, Toggle } from '@/components/ui';
import { useNavPerms } from '@/components/topnav/navPerms';
import { pageAtLeast } from '@/domain/pages';
import { formatDate } from '@/lib/format';
import { createScenario, listScenarios, type ScenarioSummary } from './state/scenarioApi';
import './scenarios.css';

const NAME_MAX = 80;
const DESCRIPTION_MAX = 600;

type Load =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly error: string }
  | { readonly kind: 'ready'; readonly scenarios: readonly ScenarioSummary[] };

function stateWords(s: ScenarioSummary): string {
  if (s.archived) return 'Archived';
  if (s.appliedAt !== null) return `Applied ${formatDate(s.appliedAt)}`;
  return 'Not applied';
}

export function ScenarioList() {
  const router = useRouter();
  const { pages } = useNavPerms();
  const canEdit = pageAtLeast(pages.estimates, 'edit');
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [archived, setArchived] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const ids = { list: useId(), create: useId(), desc: useId() };

  const refresh = useCallback(async (withArchived: boolean) => {
    const r = await listScenarios(withArchived);
    setLoad(r.ok ? { kind: 'ready', scenarios: r.value } : { kind: 'failed', error: r.error });
  }, []);

  useEffect(() => {
    let live = true;
    void listScenarios(archived).then((r) => {
      if (live)
        setLoad(r.ok ? { kind: 'ready', scenarios: r.value } : { kind: 'failed', error: r.error });
    });
    return () => {
      live = false;
    };
  }, [archived]);

  const trimmed = name.trim();
  const nameError =
    trimmed.length > NAME_MAX ? `A name is at most ${NAME_MAX} characters.` : undefined;

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (trimmed === '' || nameError !== undefined || creating) return;
    setCreating(true);
    setCreateError(null);
    const r = await createScenario(trimmed, description.trim());
    setCreating(false);
    if (!r.ok) {
      setCreateError(r.error);
      void refresh(archived);
      return;
    }
    router.push(`/scenarios/${encodeURIComponent(r.value.id)}`);
  };

  return (
    <div className="page-inset">
      <header className="sc-head">
        <Link className="sc-back" href="/demand">
          ← Quotations
        </Link>
        <h1 className="sc-head__claim">Try a change on a copy before it touches the live plan</h1>
        <p className="sc-head__meta">
          A scenario is a shared copy of the plan. Edit it, compare it with the live plan by
          quarter, skill and project, and apply what holds up. Nothing here changes the live plan
          until someone applies it.
        </p>
      </header>

      <div className="sc-stack">
        {canEdit ? (
          <section className="sc-section" aria-labelledby={ids.create}>
            <SectionHead id={ids.create} title="New scenario" />
            <form className="card sc-create" onSubmit={(e) => void create(e)}>
              <Field
                label="Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={NAME_MAX + 20}
                error={nameError}
                help="Copies the live plan as it is now."
                required
                block
              />
              <label className="sc-label" htmlFor={ids.desc}>
                What it tests (optional)
                <textarea
                  id={ids.desc}
                  className="sc-textarea"
                  value={description}
                  maxLength={DESCRIPTION_MAX}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              {createError !== null ? (
                <Banner type="critical" title="The scenario was not created" detail={createError} />
              ) : null}
              <div className="sc-create__row">
                <Button
                  type="submit"
                  size="sm"
                  loading={creating}
                  aria-disabled={trimmed === '' || nameError !== undefined || undefined}
                >
                  Copy the live plan
                </Button>
              </div>
            </form>
          </section>
        ) : null}

        <section className="sc-section" aria-labelledby={ids.list}>
          <SectionHead
            id={ids.list}
            title="Scenarios"
            note={
              load.kind === 'ready'
                ? `${load.scenarios.length} ${archived ? 'in all' : 'open'}, most recently edited first.`
                : undefined
            }
          />
          <div className="sc-tools">
            <Toggle checked={archived} onChange={setArchived} label="Show archived" />
          </div>
          {load.kind === 'loading' ? (
            <p className="sc-note" role="status">
              Reading scenarios…
            </p>
          ) : load.kind === 'failed' ? (
            <Banner
              type="critical"
              title="Scenarios could not be read"
              detail={`${load.error} The live plan is unaffected; reload to try again.`}
            />
          ) : load.scenarios.length === 0 ? (
            <div className="card">
              <EmptyState
                title="No scenarios yet"
                hint={
                  canEdit
                    ? 'Copy the live plan above to try a change without touching it.'
                    : 'Someone with Edit on Quotations can create one; you will see it here.'
                }
              />
            </div>
          ) : (
            <ul className="card sc-card sc-list">
              {load.scenarios.map((s) => (
                <li key={s.id} className="sc-list__item">
                  <Link className="sc-list__name" href={`/scenarios/${encodeURIComponent(s.id)}`}>
                    {s.name}
                  </Link>
                  <span className="sc-list__state">{stateWords(s)}</span>
                  {s.description ? <p className="sc-list__desc">{s.description}</p> : null}
                  <p className="sc-list__meta">
                    Copied by {s.createdBy} on {formatDate(s.createdAt)} · last edited by{' '}
                    {s.updatedBy} on {formatDate(s.updatedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
