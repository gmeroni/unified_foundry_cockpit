// The workspace store: people, areas, budget groups and settings, shared by every
// board view in the tab. Same shape as a board store (optimistic apply, one batch
// in flight, retry with the same opId, a change feed) with far less in it,
// because a workspace edit is small, rare and has no undo.
//
// NO UNDO, NO CASCADE. A person rename is not something people ctrl-Z, and
// deletePerson reassigns rows SERVER-SIDE (the op carries `reassignTo`): the
// server also emits the row updates, so open boards learn of them through their
// own feeds. This store only sends the one workspace op the domain defines.
//
// RECONCILING IS COARSER THAN A BOARD'S. A conflict on a single field adopts the
// server's value; anything else the server refuses (a rejected op, a whole-op
// conflict) refetches the workspace and re-applies what is still queued. That is
// far less code than per-op inverses, and a workspace is small enough to refetch.
// A remote change to a field with a local edit in flight keeps the local value.
//
// THE CLIENT DOES NOT CHECK ROLES. Settings are admin-only and people edits need
// write; the server decides, and a refusal comes back as `rejected` or a 403
// (`permission-changed`). The views already hide controls from `TlAccess`.

import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';
import type {
  FieldPatch,
  TlArea,
  TlBudgetGroup,
  TlChange,
  TlOpResult,
  TlPerson,
  TlPersonEditable,
  TlWorkspaceOp,
  TlWorkspacePayload,
  TlWorkspaceSettings,
} from '@/domain/timelines';
import { newId as nanoId } from '@/lib/ids';
import { createTimelinesApi, toFailure } from './api';
import { changedKeys } from './apply';
import type { FetchFn, TimelinesApi } from './api';
import { timelinesEvents } from './events';
import type { TimelinesEventBus } from './events';
import { createOpQueue } from './queue';
import type { QueueItem } from './queue';
import type { CommandResult, WorkspaceState, WorkspaceStore } from './types';

export interface WorkspaceStoreDeps {
  api?: TimelinesApi;
  fetch?: FetchFn;
  newId?: () => string;
  bus?: TimelinesEventBus;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export type WorkspaceStoreApi = StoreApi<WorkspaceStore>;

interface WsData {
  people: Map<string, TlPerson>;
  areas: TlArea[];
  budgetGroups: TlBudgetGroup[];
  settings: TlWorkspaceSettings;
}

interface WsBatch extends QueueItem {
  opId: string;
  ops: TlWorkspaceOp[];
}

type Loose = Record<string, unknown>;

const DEFAULT_SETTINGS: TlWorkspaceSettings = {
  timezone: 'Europe/Rome',
  adoBaseUrl: null,
  adoIterationPattern: null,
};

function patched<T extends object>(obj: T, fields: object): T {
  const out = { ...obj } as unknown as Loose;
  for (const [k, v] of Object.entries(fields) as [string, { to: unknown } | undefined][]) {
    if (v) out[k] = v.to;
  }
  return out as T;
}

/** Applies one workspace op to `d` in place. Pure apart from that. */
export function applyWorkspaceOp(d: WsData, op: TlWorkspaceOp): void {
  switch (op.kind) {
    case 'person.create':
      if (d.people.has(op.person.id)) return;
      d.people.set(op.person.id, {
        fullName: null,
        areaId: null,
        role: null,
        kind: 'member',
        color: null,
        active: true,
        ...op.person,
      });
      return;
    case 'person.update': {
      const p = d.people.get(op.id);
      if (p) d.people.set(op.id, patched(p, op.fields));
      return;
    }
    case 'person.delete':
      d.people.delete(op.id);
      return;
    case 'area.create':
      if (!d.areas.some((a) => a.id === op.area.id)) d.areas = [...d.areas, op.area];
      return;
    case 'area.update':
      d.areas = d.areas.map((a) => (a.id === op.id ? patched(a, op.fields) : a));
      return;
    case 'area.delete':
      d.areas = d.areas.filter((a) => a.id !== op.id);
      return;
    case 'budgetGroup.create':
      if (!d.budgetGroups.some((g) => g.id === op.group.id))
        d.budgetGroups = [...d.budgetGroups, op.group];
      return;
    case 'budgetGroup.update':
      d.budgetGroups = d.budgetGroups.map((g) => (g.id === op.id ? patched(g, op.fields) : g));
      return;
    case 'budgetGroup.delete':
      d.budgetGroups = d.budgetGroups.filter((g) => g.id !== op.id);
      return;
    case 'settings.update':
      d.settings = patched(d.settings, op.fields);
      return;
  }
}

function keysOf(ops: readonly TlWorkspaceOp[]): Set<string> {
  const keys = new Set<string>();
  for (const op of ops) {
    if ('fields' in op && 'id' in op) {
      const prefix = op.kind.split('.')[0];
      for (const k of Object.keys(op.fields)) keys.add(`${prefix}:${op.id}:${k}`);
    } else if (op.kind === 'settings.update') {
      for (const k of Object.keys(op.fields)) keys.add(`settings::${k}`);
    }
  }
  return keys;
}

function mergeEntity<T extends object>(
  cur: T | undefined,
  after: T,
  prefix: string,
  skip: ReadonlySet<string>,
  keys: readonly string[] | null,
): T {
  if (!cur) return after;
  // AN UPDATE TOUCHES ONLY ITS OWN FIELDS: copying the whole `after` would put
  // back a value our own later, echo-skipped edit replaced (see apply.ts).
  const curLoose = cur as unknown as Loose;
  const afterLoose = after as unknown as Loose;
  const out = (keys === null ? { ...after } : { ...cur }) as unknown as Loose;
  for (const k of keys ?? Object.keys(after)) {
    if (!(k in afterLoose)) continue;
    out[k] = skip.has(`${prefix}:${k}`) ? curLoose[k] : afterLoose[k];
  }
  return out as unknown as T;
}

/** Applies feed entries to `d` in place; fields in `skip` keep their local value. */
export function applyWorkspaceChanges(
  d: WsData,
  changes: readonly TlChange[],
  skip: ReadonlySet<string>,
): void {
  for (const c of changes) {
    switch (c.entity) {
      case 'person': {
        if (c.after === null) d.people.delete(c.entityId);
        else {
          const p = c.after as TlPerson;
          d.people.set(
            p.id,
            mergeEntity(d.people.get(p.id), p, `person:${p.id}`, skip, changedKeys(c)),
          );
        }
        break;
      }
      case 'area': {
        d.areas = d.areas.filter((a) => a.id !== c.entityId);
        if (c.after !== null)
          d.areas = [...d.areas, c.after as TlArea].sort((a, b) => a.position - b.position);
        break;
      }
      case 'budgetGroup': {
        d.budgetGroups = d.budgetGroups.filter((g) => g.id !== c.entityId);
        if (c.after !== null) d.budgetGroups = [...d.budgetGroups, c.after as TlBudgetGroup];
        break;
      }
      case 'settings':
        if (c.after !== null)
          d.settings = mergeEntity(
            d.settings,
            c.after as TlWorkspaceSettings,
            'settings:',
            skip,
            changedKeys(c),
          );
        break;
      default:
        break;
    }
  }
}

function dataOf(p: TlWorkspacePayload): WsData {
  return {
    people: new Map(p.people.map((x) => [x.id, x])),
    areas: [...p.areas].sort((a, b) => a.position - b.position),
    budgetGroups: [...p.budgetGroups],
    settings: p.settings,
  };
}

const OK: CommandResult = { ok: true };
const fail = (reason: string): CommandResult => ({ ok: false, reason });

function diff<T extends object>(cur: T, fields: Partial<T>): FieldPatch<T> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of Object.keys(fields) as (keyof T)[]) {
    if (fields[k] !== cur[k]) out[k as string] = { from: cur[k], to: fields[k] };
  }
  return out as FieldPatch<T>;
}

export function createWorkspaceStore(deps: WorkspaceStoreDeps = {}): WorkspaceStoreApi {
  const api = deps.api ?? createTimelinesApi(deps.fetch);
  const newId = deps.newId ?? nanoId;
  const bus = deps.bus ?? timelinesEvents;
  let data: WsData = { people: new Map(), areas: [], budgetGroups: [], settings: DEFAULT_SETTINGS };
  const ownOpIds = new Set<string>();
  let needsSync = false;
  let syncing = false;
  let loadPromise: Promise<void> | null = null;

  return createStore<WorkspaceStore>()((set, get) => {
    const publish = (extra: Partial<WorkspaceState> = {}): void =>
      set({
        people: data.people,
        areas: data.areas,
        budgetGroups: data.budgetGroups,
        settings: data.settings,
        ...extra,
      });

    const pendingOps = (): TlWorkspaceOp[] => queue.snapshot().flatMap((b) => b.ops);

    async function refetch(): Promise<void> {
      const payload = await api.fetchWorkspace();
      data = dataOf(payload);
      for (const b of queue.snapshot()) for (const op of b.ops) applyWorkspaceOp(data, op);
      needsSync = false;
      publish({ wrev: payload.wrev, status: 'ready', failure: null });
    }

    const queue = createOpQueue<WsBatch>({
      baseDelayMs: deps.baseDelayMs,
      maxDelayMs: deps.maxDelayMs,
      send: (b) => api.postWorkspaceOps({ opId: b.opId, baseRev: get().wrev, ops: b.ops }),
      beforeSend: async () => {
        if (needsSync) await get().sync();
      },
      onResult(batch, result: TlOpResult) {
        const wrev = get().wrev;
        let next = wrev;
        if (result.rev === wrev + 1) next = result.rev;
        else if (result.rev > wrev + 1) needsSync = true;

        let refetchNeeded = result.rejected.length > 0;
        for (const rej of result.rejected) bus.emit({ kind: 'rejected', reason: rej.reason });
        for (const cf of result.conflicts) {
          const op = batch.ops[cf.opIndex];
          if (op && cf.field !== null && cf.reason === 'changed' && 'id' in op && 'fields' in op) {
            const prefix = op.kind.split('.')[0];
            const patch = { [cf.field]: { from: cf.server, to: cf.server } };
            if (prefix === 'person') {
              const p = data.people.get(op.id);
              if (p) data.people.set(op.id, patched(p, patch));
            } else if (prefix === 'area') {
              data.areas = data.areas.map((a) => (a.id === op.id ? patched(a, patch) : a));
            } else {
              data.budgetGroups = data.budgetGroups.map((g) =>
                g.id === op.id ? patched(g, patch) : g,
              );
            }
          } else if (op?.kind === 'settings.update' && cf.field !== null) {
            data.settings = patched(data.settings, {
              [cf.field]: { from: cf.server, to: cf.server },
            });
          } else {
            refetchNeeded = true;
          }
          bus.emit({ kind: 'conflict', field: cf.field, rowName: null });
        }
        publish({ wrev: next });
        if (refetchNeeded) void refetch().catch(() => undefined);
      },
      onDropped(_batch, failure) {
        bus.emit({ kind: 'error', message: failure.message });
        void refetch().catch(() => undefined);
      },
      onStatus: () => undefined,
      onSignedOut: () => bus.emit({ kind: 'signed-out' }),
      onForbidden() {
        queue.clear();
        bus.emit({ kind: 'permission-changed', level: 'read' });
        void refetch().catch(() => undefined);
      },
      onOffline: (pending) => bus.emit({ kind: 'offline', pending }),
    });

    function send(ops: TlWorkspaceOp[]): CommandResult {
      if (get().status !== 'ready') return fail('The workspace is not loaded.');
      const opId = newId();
      ownOpIds.add(opId);
      data = {
        ...data,
        people: new Map(data.people),
        areas: [...data.areas],
        budgetGroups: [...data.budgetGroups],
      };
      for (const op of ops) applyWorkspaceOp(data, op);
      publish();
      queue.enqueue({ opId, ops });
      return OK;
    }

    const initial: WorkspaceState = {
      status: 'loading',
      failure: null,
      people: data.people,
      areas: data.areas,
      budgetGroups: data.budgetGroups,
      settings: data.settings,
      wrev: 0,
    };

    return {
      ...initial,
      load() {
        if (loadPromise) return loadPromise;
        if (get().status === 'ready') return Promise.resolve();
        loadPromise = refetch()
          .catch((e: unknown) => {
            const failure = toFailure(e);
            if (failure.code === 'unauthenticated') bus.emit({ kind: 'signed-out' });
            set({ status: 'error', failure });
          })
          .finally(() => {
            loadPromise = null;
          });
        return loadPromise;
      },
      async sync() {
        if (get().status !== 'ready' || syncing) return;
        syncing = true;
        try {
          const res = await api.fetchWorkspaceChanges(get().wrev);
          if (res.reset === true) {
            await refetch();
            return;
          }
          const fresh = res.changes.filter((c) => !ownOpIds.has(c.opId));
          data = { ...data, people: new Map(data.people) };
          applyWorkspaceChanges(data, fresh, keysOf(pendingOps()));
          needsSync = false;
          publish({ wrev: Math.max(get().wrev, res.rev) });
        } catch {
          // Transient: the next poll tries again.
        } finally {
          syncing = false;
        }
      },
      createPerson(fields: Partial<TlPersonEditable> & { name: string }) {
        const id = newId();
        send([{ kind: 'person.create', person: { ...fields, id } }]);
        return id;
      },
      updatePerson(id, fields) {
        const cur = get().people.get(id);
        if (!cur) return fail('That person no longer exists.');
        if (fields.name !== undefined && fields.name.trim() === '')
          return fail('A person needs a name.');
        const patch = diff<TlPersonEditable>(cur, fields);
        return Object.keys(patch).length === 0
          ? OK
          : send([{ kind: 'person.update', id, fields: patch }]);
      },
      deletePerson(id, reassignTo) {
        if (!get().people.has(id)) return fail('That person no longer exists.');
        if (reassignTo === id) return fail('Choose someone else to take over.');
        return send([{ kind: 'person.delete', id, reassignTo }]);
      },
      createArea(name) {
        const id = newId();
        const position = get().areas.reduce((m, a) => Math.max(m, a.position), 0) + 1000;
        send([{ kind: 'area.create', area: { id, name: name.trim(), position } }]);
        return id;
      },
      updateArea(id, fields) {
        const cur = get().areas.find((a) => a.id === id);
        if (!cur) return fail('That area no longer exists.');
        const patch = diff<{ name: string; position: number }>(cur, fields);
        return Object.keys(patch).length === 0
          ? OK
          : send([{ kind: 'area.update', id, fields: patch }]);
      },
      deleteArea: (id) => send([{ kind: 'area.delete', id }]),
      createBudgetGroup(name, plannedMdTenths) {
        const id = newId();
        send([{ kind: 'budgetGroup.create', group: { id, name: name.trim(), plannedMdTenths } }]);
        return id;
      },
      updateBudgetGroup(id, fields) {
        const cur = get().budgetGroups.find((g) => g.id === id);
        if (!cur) return fail('That budget group no longer exists.');
        const patch = diff<{ name: string; plannedMdTenths: number | null }>(cur, fields);
        return Object.keys(patch).length === 0
          ? OK
          : send([{ kind: 'budgetGroup.update', id, fields: patch }]);
      },
      deleteBudgetGroup: (id) => send([{ kind: 'budgetGroup.delete', id }]),
      updateSettings(fields) {
        const patch = diff<TlWorkspaceSettings>(get().settings, fields);
        return Object.keys(patch).length === 0
          ? OK
          : send([{ kind: 'settings.update', fields: patch }]);
      },
    };
  });
}
