// Pure model of the time machine page (RQ-0004): the version list grouped by
// day, the words for one version, the summary of what a restore would do, and
// the confirm sentence. No React, no fetch.
//
// A VERSION IS "THE BOARD BEFORE SOMEONE'S EDITS". The server takes one as each
// editing session begins (db/timelinesVersions.ts), so the honest label names
// the person whose session followed: "Before Jane Doe's edits". A version taken
// by a restore reads "Before Jane Doe's restore", which is what "Undo restore"
// puts back.
//
// TIMES ARE IN THE WORKSPACE ZONE, like Activity, and days reuse its helpers.

import type {
  TlBoardVersionMeta,
  TlRestoreRefusal,
  TlVersionRowRef,
  TlVersionSummary,
} from '@/domain/timelines';
import { formatDate } from '@/engine/timelines';
import type { DateFormat } from '@/engine/timelines';
import { dayHeading, dayOf, timeOf } from '../Activity/activityModel';
import type { HomeOrigin } from '../Home/homeModel';

export interface VersionDay {
  day: string;
  heading: string;
  versions: TlBoardVersionMeta[];
}

/** Versions (newest first) grouped by calendar day in `timeZone`, newest day first. */
export function groupVersions(
  versions: readonly TlBoardVersionMeta[],
  timeZone: string,
): VersionDay[] {
  const out: VersionDay[] = [];
  for (const v of versions) {
    const day = dayOf(v.takenAt, timeZone);
    const last = out[out.length - 1];
    if (last && last.day === day) last.versions.push(v);
    else out.push({ day, heading: dayHeading(day), versions: [v] });
  }
  return out;
}

export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;

/** "Before Jane Doe's edits" / "Before Jane Doe's restore". */
export function versionTitle(v: TlBoardVersionMeta): string {
  const who = v.actorName ?? 'Former user';
  return v.reason === 'restore' ? `Before ${who}'s restore` : `Before ${who}'s edits`;
}

/** "14:32 · 42 rows". */
export function versionDetail(v: TlBoardVersionMeta, timeZone: string): string {
  return `${timeOf(v.takenAt, timeZone)} \u00b7 ${plural(v.rowCount, 'row')}`;
}

/** "17 Dec 2026 14:32" in the person's date format and the workspace zone. */
export function versionWhen(
  v: Pick<TlBoardVersionMeta, 'takenAt'>,
  timeZone: string,
  dateFormat: DateFormat,
): string {
  return `${formatDate(dayOf(v.takenAt, timeZone), dateFormat)} ${timeOf(v.takenAt, timeZone)}`;
}

const BOARD_FIELD_LABEL: Record<string, string> = {
  name: 'name',
  leadId: 'lead',
  plannedMdTenths: 'planned MD',
  budgetGroupId: 'budget group',
  dependencyMode: 'dependency mode',
  workingDays: 'working days',
  adoFeatureId: 'DevOps feature',
  adoAreaPath: 'DevOps area path',
};

export interface SummaryPart {
  key: string;
  /** "Brings back 3 rows". */
  sentence: string;
  /** Row names, when the part is about rows; at most ROW_NAMES_SHOWN. */
  rows: TlVersionRowRef[];
  /** How many more rows than `rows` lists. */
  more: number;
}

export const ROW_NAMES_SHOWN = 8;

function rowPart(key: string, verb: string, refs: readonly TlVersionRowRef[]): SummaryPart | null {
  if (refs.length === 0) return null;
  const rows = refs.slice(0, ROW_NAMES_SHOWN);
  return {
    key,
    sentence: `${verb} ${plural(refs.length, 'row')}`,
    rows,
    more: refs.length - rows.length,
  };
}

/** What restoring would do, as short sentences; empty when the version equals the board. */
export function summaryParts(s: TlVersionSummary): SummaryPart[] {
  const parts: (SummaryPart | null)[] = [
    rowPart('added', 'Brings back', s.rows.added),
    rowPart('removed', 'Removes', s.rows.removed),
    rowPart('changed', 'Changes', s.rows.changed),
  ];
  const deps: string[] = [];
  if (s.deps.added > 0)
    deps.push(`brings back ${plural(s.deps.added, 'dependency', 'dependencies')}`);
  if (s.deps.removed > 0)
    deps.push(`removes ${plural(s.deps.removed, 'dependency', 'dependencies')}`);
  if (s.deps.changed > 0)
    deps.push(`changes ${plural(s.deps.changed, 'dependency', 'dependencies')}`);
  if (deps.length > 0) {
    const text = deps.join(', ');
    parts.push({
      key: 'deps',
      sentence: text.charAt(0).toUpperCase() + text.slice(1),
      rows: [],
      more: 0,
    });
  }
  const links: string[] = [];
  if (s.links.added.length > 0) links.push(`relinks ${plural(s.links.added.length, 'quotation')}`);
  if (s.links.removed.length > 0)
    links.push(`unlinks ${plural(s.links.removed.length, 'quotation')}`);
  if (links.length > 0) {
    const text = links.join(', ');
    parts.push({
      key: 'links',
      sentence: text.charAt(0).toUpperCase() + text.slice(1),
      rows: [],
      more: 0,
    });
  }
  if (s.boardFields.length > 0) {
    const names = s.boardFields.map((f) => BOARD_FIELD_LABEL[f] ?? f);
    parts.push({
      key: 'board',
      sentence: `Sets the board's ${names.join(', ')} back`,
      rows: [],
      more: 0,
    });
  }
  return parts.filter((p): p is SummaryPart => p !== null);
}

/** The body of the confirm dialog: the date, and what a restore reverts. */
export function confirmMessage(when: string): string {
  return (
    `The board goes back to how it was on ${when}. Every change made to this board since then is reverted, ` +
    `including other people's. The restore shows in Activity, and you can undo it from this list.`
  );
}

/** One refusal as a sentence: "Row #12 "Design", owner: That person is no longer...". */
export const refusalText = (r: TlRestoreRefusal): string => `${r.what}: ${r.reason}`;

/** The page itself; `?from=portfolio` rides along as it does to Activity (RQ-0001). */
export function timeMachineHref(boardId: string, origin: HomeOrigin): string {
  const base = `/timelines/${encodeURIComponent(boardId)}/time-machine`;
  return origin === 'portfolio' ? `${base}?from=portfolio` : base;
}

export const versionsUrl = (boardId: string): string =>
  `/api/timelines/boards/${encodeURIComponent(boardId)}/versions`;

export const versionUrl = (boardId: string, versionId: string): string =>
  `${versionsUrl(boardId)}/${encodeURIComponent(versionId)}`;

export const restoreUrl = (boardId: string, versionId: string): string =>
  `${versionUrl(boardId, versionId)}/restore`;
