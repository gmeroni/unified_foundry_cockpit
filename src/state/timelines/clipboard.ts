// The Timelines clipboard: copied rows as a versioned JSON payload on the system
// clipboard, with an in-memory fallback.
//
// A VERSIONED, SELF-DESCRIBING PAYLOAD. `{kind:'timelines-rows', v:1, rows, deps}`
// is what Ctrl+C writes and the only thing Ctrl+V accepts. Anything else on the
// clipboard (a sentence, another app's JSON, a payload of a future version this
// code cannot read) pastes NOTHING, rather than something guessed from it. The
// parser validates every field, so a hand-edited or hostile string cannot make a
// row with a level of 7 or a parent that comes after its child.
//
// THE SYSTEM CLIPBOARD CAN SAY NO. readText needs a permission prompt in some
// browsers and fails outright on an insecure origin; writeText fails without a
// user gesture. So every write is also kept in memory, and a read whose
// clipboard call THROWS falls back to that copy. A read that SUCCEEDS with
// foreign text does not: what the person last copied anywhere else wins.
//
// WHAT PASTE DOES WITH THE PAYLOAD (levels, dependency remapping, ADO ids) is
// ops.ts buildPaste; this file only moves the payload in and out.

import { TL_DEP_TYPES, TL_STATUSES } from '@/domain/timelines';
import type { ClipDep, ClipRow } from './ops';

export type { ClipDep, ClipRow } from './ops';

export interface ClipboardPayload {
  kind: 'timelines-rows';
  v: 1;
  rows: ClipRow[];
  deps: ClipDep[];
}

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
  readText(): Promise<string>;
}

const MAX_ROWS = 5000;

export function serializePayload(rows: readonly ClipRow[], deps: readonly ClipDep[]): string {
  const payload: ClipboardPayload = {
    kind: 'timelines-rows',
    v: 1,
    rows: [...rows],
    deps: [...deps],
  };
  return JSON.stringify(payload);
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';
const intOrNull = (v: unknown): v is number | null => v === null || Number.isInteger(v);

function parseRow(v: unknown, seen: ReadonlySet<string>): ClipRow | null {
  if (!isRecord(v)) return null;
  const { key, parentKey, level, name, status } = v;
  if (!isStr(key) || key === '' || seen.has(key)) return null;
  if (parentKey !== null && !(isStr(parentKey) && seen.has(parentKey))) return null;
  if (level !== 1 && level !== 2 && level !== 3) return null;
  if (!isStr(name)) return null;
  if (!TL_STATUSES.includes(status as never)) return null;
  const so = v.statusOverride;
  if (so !== null && !TL_STATUSES.includes(so as never)) return null;
  if (!strOrNull(v.color) || !strOrNull(v.ownerId) || !strOrNull(v.coOwnerId)) return null;
  if (!strOrNull(v.start) || !strOrNull(v.end)) return null;
  if (typeof v.pct !== 'number' || !intOrNull(v.effortTenths) || !intOrNull(v.adoId)) return null;
  if (typeof v.milestone !== 'boolean') return null;
  if (!Array.isArray(v.tags) || !v.tags.every(isStr)) return null;
  return {
    key,
    parentKey,
    level,
    name,
    color: v.color,
    ownerId: v.ownerId,
    coOwnerId: v.coOwnerId,
    status: status as ClipRow['status'],
    statusOverride: so as ClipRow['statusOverride'],
    start: v.start,
    end: v.end,
    pct: v.pct,
    effortTenths: v.effortTenths,
    milestone: v.milestone,
    tags: [...v.tags],
    adoId: v.adoId,
  };
}

/** The payload in `text`, or null for anything that is not exactly one. */
export function parsePayload(text: string): ClipboardPayload | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || raw.kind !== 'timelines-rows' || raw.v !== 1) return null;
  if (!Array.isArray(raw.rows) || !Array.isArray(raw.deps)) return null;
  if (raw.rows.length === 0 || raw.rows.length > MAX_ROWS) return null;

  const rows: ClipRow[] = [];
  const seen = new Set<string>();
  for (const r of raw.rows) {
    const row = parseRow(r, seen);
    if (!row) return null;
    seen.add(row.key);
    rows.push(row);
  }
  const deps: ClipDep[] = [];
  for (const d of raw.deps) {
    if (!isRecord(d) || !isStr(d.predId) || !isStr(d.succId)) return null;
    if (!TL_DEP_TYPES.includes(d.type as never) || !Number.isInteger(d.lagDays)) return null;
    deps.push({
      predId: d.predId,
      succId: d.succId,
      type: d.type as ClipDep['type'],
      lagDays: d.lagDays as number,
      // absent in a clip from before per-link strictness: follow the board
      strictness: d.strictness === 'flexible' || d.strictness === 'strict' ? d.strictness : null,
    });
  }
  return { kind: 'timelines-rows', v: 1, rows, deps };
}

export interface TimelinesClipboard {
  write(rows: readonly ClipRow[], deps: readonly ClipDep[]): Promise<void>;
  read(): Promise<ClipboardPayload | null>;
}

/** `source` defaults to navigator.clipboard when there is one; null forces memory only. */
export function createClipboard(source?: ClipboardLike | null): TimelinesClipboard {
  let memory: string | null = null;
  const system = (): ClipboardLike | null => {
    if (source !== undefined) return source;
    return typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null;
  };
  return {
    async write(rows, deps) {
      const text = serializePayload(rows, deps);
      memory = text;
      try {
        await system()?.writeText(text);
      } catch {
        // Kept in memory; paste in this tab still works.
      }
    },
    async read() {
      const sys = system();
      if (sys) {
        try {
          return parsePayload(await sys.readText());
        } catch {
          // Denied or unavailable: use what this tab copied.
        }
      }
      return memory === null ? null : parsePayload(memory);
    },
  };
}
