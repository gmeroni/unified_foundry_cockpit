/**
 * A scenario open for editing: its plan in the store, and its own autosave.
 * docs/design/2026-12-scenarios.md, "Scenario mode", is the design.
 *
 * THE LIVE SAVE PATH IS NOT USED, AND CANNOT BE. Opening latches the document
 * (src/state/scenarioMode.ts) before the plan touches the store, and from then
 * on src/state/persistence.ts refuses to save, adopt, sync or arm anything.
 * This module is the only thing that saves the store, and it saves it to
 * `PUT /api/scenarios/<id>/plan`, nowhere else.
 *
 * THE SAME SHAPE AS THE LIVE AUTOSAVE, kept small: one debounce per burst
 * (1500 ms, persistence.ts says why that number), saves one at a time, the
 * scenario's revision as `If-Match`. A 409 means someone else saved this
 * scenario first: their plan is adopted and this burst is reported lost, the
 * snapshot's rule. A failure keeps the plan dirty, and `flush` retries it.
 *
 * LOADING IS NOT AN EDIT. The plan goes in under `withoutScope` (it is not
 * measured against the old seed) and `withoutHistory` with `clearHistory`
 * (undo-financials: a plain replaceAll would be an undoable "Import data" step
 * back to the seed).
 */

import type { AppState } from '@/domain/types';
import { PAGES, type PageGrants } from '@/domain/pages';
import { clearHistory, withoutHistory } from '@/state/history';
import { enterScenarioDocument } from '@/state/scenarioMode';
import { useStore } from '@/state/store';
import { setWriteScope, withoutScope } from '@/state/writeScope';
import { fetchScenario, savePlan, type Scenario } from './scenarioApi';

export const SCENARIO_DEBOUNCE_MS = 1500;

export type ScenarioSaveEvent =
  | { readonly kind: 'saving' }
  | { readonly kind: 'saved'; readonly rev: number }
  | { readonly kind: 'conflict'; readonly discarded: boolean }
  | { readonly kind: 'failed'; readonly message: string };

const listeners = new Set<(e: ScenarioSaveEvent) => void>();

export function onScenarioSave(listener: (e: ScenarioSaveEvent) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(e: ScenarioSaveEvent): void {
  for (const l of listeners) l(e);
}

let open: { id: string; rev: number } | null = null;
let adopting = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let chain: Promise<void> = Promise.resolve();
let dirty = false;
let stop: (() => void) | null = null;

/** Every page at View: the write scope that refuses every edit, for a Quotations viewer. */
const READ_ONLY: PageGrants = Object.freeze(
  Object.fromEntries(PAGES.map((p) => [p, 'view'])) as Record<(typeof PAGES)[number], 'view'>,
);

function adopt(plan: AppState): void {
  adopting = true;
  try {
    withoutHistory(() => withoutScope(() => useStore.getState().replaceAll(plan)));
    clearHistory('boot');
  } finally {
    adopting = false;
  }
}

async function save(data: AppState): Promise<void> {
  if (open === null) return;
  const { id } = open;
  const result = await savePlan(id, open.rev, data);
  if (result.ok) {
    open = { id, rev: result.value };
    // Only the newest snapshot clears dirty: a later burst may be queued.
    if (useStore.getState().data === data && timer === null) dirty = false;
    emit({ kind: 'saved', rev: result.value });
    return;
  }
  if (result.status === 409) {
    const discarded = timer !== null;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const fresh = await fetchScenario(id);
    if (fresh.ok) {
      open = { id, rev: fresh.value.rev };
      adopt(fresh.value.plan);
      dirty = false;
    }
    emit({ kind: 'conflict', discarded });
    return;
  }
  emit({ kind: 'failed', message: result.error });
}

function queue(data: AppState): void {
  chain = chain.then(
    () => save(data),
    () => save(data),
  );
}

/**
 * Open `scenario` in this document. `'reload'` when this document has already
 * booted the live plan: the caller must reload the page rather than load a
 * scenario into a store live autosave is subscribed to.
 */
export function openScenarioDocument(scenario: Scenario, canEdit: boolean): 'opened' | 'reload' {
  if (!enterScenarioDocument(scenario.id)) return 'reload';
  open = { id: scenario.id, rev: scenario.rev };
  // A viewer's edits are refused before they are made, as on the live pages.
  setWriteScope(canEdit ? null : READ_ONLY);
  adopt(scenario.plan);
  if (!canEdit) return 'opened';

  stop?.();
  stop = useStore.subscribe((state, prev) => {
    if (adopting || state.data === prev.data) return;
    dirty = true;
    if (timer === null) emit({ kind: 'saving' });
    else clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      queue(state.data);
    }, SCENARIO_DEBOUNCE_MS);
  });
  return 'opened';
}

/** True while an edit exists in this tab and not yet in the scenario. */
export function scenarioDirty(): boolean {
  return dirty;
}

/** Send a pending burst now and wait for every save to settle. */
export async function flushScenario(): Promise<void> {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
    queue(useStore.getState().data);
  } else if (dirty) {
    queue(useStore.getState().data);
  }
  await chain;
}

/** The revision this tab last saw. */
export function scenarioRevision(): number | null {
  return open?.rev ?? null;
}

/** Tests only. */
export function closeScenarioDocumentForTests(): void {
  stop?.();
  stop = null;
  if (timer !== null) clearTimeout(timer);
  timer = null;
  open = null;
  dirty = false;
  chain = Promise.resolve();
}
