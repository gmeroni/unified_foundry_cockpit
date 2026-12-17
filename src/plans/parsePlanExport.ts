// Reads the planning tool's HTML export into a `PlanExport`. The tool writes its
// whole state as JSON inside `<script id="app-data">`; this module finds that
// block by text search (never DOMParser) and keeps only what the plan modules
// read. Everything else in the file -- owners, emails, ADO snapshots, the
// backlog, UI state -- is dropped here, so none of it can reach the store.
//
// PEOPLE ARE DROPPED TOO, labels included. The tool's per-task `owner` and
// per-project `lead` are short labels, but in the real export some are a
// first and last name, and no view on the Delivery plans page needs a person:
// it reads schedule and effort. The fields stay in the type, always '', so a
// later need is a decision to make here, not a silent leak.
//
// Throws PlanImportError with a code only. No error message carries file content.

import type { PlanExport, PlanProject, PlanTask, PlanTaskStatus } from '@/domain/plan';
import { isIsoDate } from '@/domain/sowFields';
import { PlanImportError } from './errors';

const APP_DATA = /<script\b[^>]*\bid\s*=\s*["']app-data["'][^>]*>([\s\S]*?)<\/script\s*>/i;

const STATUS = new Map<string, PlanTaskStatus>([
  ['Da avviare', 'not-started'],
  ['In corso', 'in-progress'],
  ['Completato', 'done'],
  ['On hold', 'on-hold'],
]);

export function parsePlanExport(html: string): PlanExport {
  const match = APP_DATA.exec(html);
  if (!match) throw new PlanImportError('not-a-plan-export');

  let data: unknown;
  try {
    data = JSON.parse(match[1]);
  } catch {
    throw new PlanImportError('unreadable-plan');
  }
  if (!isRecord(data) || !Array.isArray(data.projects)) {
    throw new PlanImportError('unreadable-plan');
  }

  return {
    kind: 'plan',
    savedAt: typeof data.savedAt === 'string' ? data.savedAt : null,
    rev: typeof data.rev === 'number' && Number.isFinite(data.rev) ? data.rev : null,
    // A plan's id is what a link points at: trimmed, and a plan with none (or a
    // repeat of an earlier id) is dropped rather than sent -- the server refuses
    // an unlinkable id, which would fail the whole upload for one bad row.
    projects: uniqueIds(data.projects.map(toProject)),
  };
}

function uniqueIds(projects: PlanProject[]): PlanProject[] {
  const seen = new Set<string>();
  return projects.filter((p) => p.id !== '' && !seen.has(p.id) && (seen.add(p.id), true));
}

function toProject(raw: unknown): PlanProject {
  const p = isRecord(raw) ? raw : {};
  const rawTasks: unknown[] = Array.isArray(p.tasks) ? p.tasks : [];
  const levels = rawTasks.map((t) => clampLevel(isRecord(t) ? t.level : undefined));
  const tasks = rawTasks.map((t, i) => {
    const level = levels[i];
    // The tool's own rule: a task is a leaf when the next one is not deeper.
    const leaf = i === levels.length - 1 || levels[i + 1] <= level;
    return toTask(isRecord(t) ? t : {}, level, leaf);
  });
  return {
    id: str(p.id).trim(),
    name: str(p.name),
    lead: '',
    closed: !!p.planClosed,
    tasks,
  };
}

function toTask(t: Record<string, unknown>, level: 1 | 2 | 3, leaf: boolean): PlanTask {
  return {
    id: str(t.id),
    level,
    name: str(t.name),
    owner: '',
    start: isIsoDate(t.start) ? t.start : null,
    end: isIsoDate(t.end) ? t.end : null,
    status: toStatus(t.status),
    pct: clampPct(t.pct),
    leaf,
    deps: Array.isArray(t.deps) ? t.deps.map(str).filter((d) => d !== '') : [],
  };
}

function toStatus(value: unknown): PlanTaskStatus {
  const mapped = typeof value === 'string' ? STATUS.get(value.trim()) : undefined;
  return mapped ?? 'not-started';
}

function clampLevel(value: unknown): 1 | 2 | 3 {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(3, Math.max(1, Math.round(n))) as 1 | 2 | 3;
}

function clampPct(value: unknown): number {
  const n = Number(value);
  if (Number.isNaN(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

function str(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
