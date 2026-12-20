// importModel -- what the Import control does with a file, with no React in it.
//
// THE FILE IS PARSED IN THE BROWSER, and only the parsed payload is uploaded
// (src/state/planSources.ts takes a `PlanExport` / `DevopsExport`). So an
// extract's staff names and free text never travel as a raw file, and the
// 2 MB cap applies to the payload the server actually validates.
//
// EVERY FAILURE IS A SENTENCE THAT NAMES THE RECOVERY. A PlanImportError's
// `code` and a PlanSourcesFailure's `code` are the whole decision; neither
// carries a cell value (src/plans/errors.ts), so the message built here cannot
// leak one. The server's own `message` is deliberately not shown: it names
// paths, which is a developer's sentence and not an editor's.
//
// TWO STEPS, THEN: PREPARE, THEN STORE. `prepareImport` reads, cleans and
// matches the file in the browser and says what it found, line by line;
// nothing is stored until the editor presses Store and `storeImport` sends
// the payload. A file that was repaired, skipped rows, or matches badly is seen
// before it becomes the page's numbers. The review lines carry counts and ids,
// never a cell's text: a title can hold anything.
//
// THE DEVOPS REVIEW SPEAKS THE FILE'S OWN UNITS. DevOps Effort is story points;
// the page converts them to man-days with the factor on /plans/settings, after
// the import. So the review says "SP" and never "MD": it describes the file, not
// the page's figures. The plan export (planning only, plansFeatures.ts) is
// reviewed as before.

import type {
  DevopsCleaning,
  DevopsExport,
  NameRef,
  PlanExport,
  PlanImportErrorCode,
  SourceKind,
  TagRule,
} from '@/domain/plan';
import { matchStories } from '@/engine/devopsMatch';
import { formatDate } from '@/lib/format';
import { cleanDevopsCsv, parseDevopsCsv } from '@/plans/parseDevopsCsv';
import { parsePlanExport } from '@/plans/parsePlanExport';
import { isPlanImportError } from '@/plans/errors';
import {
  PlanSourcesFailure,
  type PlanSourcesFailureCode,
  type PlanSourcesState,
} from '@/state/planSources';

export interface ImportKindCopy {
  title: string;
  /** One line saying what the export is, and what the page does with it. */
  says: string;
  accept: string;
  inputLabel: string;
  noun: string;
}

export const IMPORT_COPY: Record<SourceKind, ImportKindCopy> = {
  plan: {
    title: 'Plan export (.html)',
    says: "Brings every plan's phases, tasks, dates and progress, so the page can draw schedules.",
    accept: '.html,.htm,text/html',
    inputLabel: 'Plan export file',
    noun: 'Plan export',
  },
  devops: {
    title: 'DevOps extract (.csv)',
    says: "Brings each story's effort in story points, so the page can count burned work against each quotation.",
    accept: '.csv,text/csv',
    inputLabel: 'DevOps extract file',
    noun: 'DevOps extract',
  },
};

export type ImportTone = 'success' | 'info' | 'error';

export interface ImportResult {
  tone: ImportTone;
  message: string;
}

const PARSE_MESSAGES: Record<PlanImportErrorCode, (detail?: string) => string> = {
  'not-a-plan-export': () =>
    'That is not a plan export. Choose the .html file saved from the planning tool.',
  'unreadable-plan': () =>
    'The plan export could not be read. Save it again from the planning tool and retry.',
  'not-a-devops-extract': () =>
    'That is not a DevOps extract. Choose the .csv from the work item query.',
  'missing-column': (detail) =>
    detail
      ? `The DevOps extract has no "${detail}" column. Add it to the query and export again.`
      : 'The DevOps extract is missing a required column. Add it to the query and export again.',
};

const UPLOAD_MESSAGES: Record<PlanSourcesFailureCode, string> = {
  unauthenticated: 'Your session has ended. Sign in again, then import.',
  forbidden: 'Only editors can import. Ask an editor to add this file.',
  'too-large':
    'That file is over 2 MB, the import limit. Trim the extract to the columns it needs.',
  invalid: "The server refused that file's contents. Export it again and retry.",
  unavailable: 'The store is unreachable right now. Try again in a minute.',
  server: 'The server could not store the import. Try again.',
  network: 'The upload did not reach the server. Check the connection and retry.',
};

/** The sentence for a failure, whichever layer threw it. */
export function importErrorMessage(error: unknown): string {
  if (isPlanImportError(error)) return PARSE_MESSAGES[error.code](error.detail);
  if (error instanceof PlanSourcesFailure) return UPLOAD_MESSAGES[error.code];
  return 'That file could not be read. Check it is the right export and retry.';
}

/** `file.text()`, with a FileReader fallback for engines and test DOMs without it. */
export function readText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file);
  });
}

/** One line of the review: what was found, and whether it needs a look. */
export interface ReviewLine {
  key: string;
  label: string;
  value: string;
  /** 'warn': something was repaired, skipped, unreadable or unmatched. */
  tone: 'plain' | 'warn';
}

/** A file read, cleaned and matched, waiting for the editor to store it. */
export interface PreparedImport {
  kind: SourceKind;
  sourceLabel: string;
  payload: PlanExport | DevopsExport;
  lines: ReviewLine[];
}

export type PrepareOutcome =
  | { ok: true; prepared: PreparedImport }
  | { ok: false; result: ImportResult };

const n = (x: number) => x.toLocaleString('en-GB');
const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
/** Ids in a sentence, at most five named. */
const ids = (list: readonly string[]) =>
  list.length <= 5
    ? list.join(', ')
    : `${list.slice(0, 5).join(', ')} and ${n(list.length - 5)} more`;

const LIVE = (state: string) => state.trim().toLowerCase() !== 'removed';

/** The review of a cleaned DevOps extract, matched against the app's project names. */
export function devopsReview(
  payload: DevopsExport,
  cleaning: DevopsCleaning,
  names: readonly NameRef[],
  rules: readonly TagRule[] = [],
): ReviewLine[] {
  const lines: ReviewLine[] = [];
  const add = (key: string, label: string, value: string, tone: ReviewLine['tone'] = 'plain') =>
    lines.push({ key, label, value, tone });

  const stories = payload.items.filter((i) => i.type.trim() === 'User Story');
  const live = stories.filter((s) => LIVE(s.state));
  const removed = stories.length - live.length;
  const sized = live.filter((s) => s.effort !== null);
  const sp = sized.reduce((t, s) => t + (s.effort ?? 0), 0);

  add(
    'rows',
    'Work items read',
    cleaning.duplicatesDropped > 0
      ? `${n(payload.items.length)}, after dropping ${plural(cleaning.duplicatesDropped, 'repeated ID')}`
      : n(payload.items.length),
  );
  add(
    'stories',
    'User stories counted',
    `${n(live.length)}${removed > 0 ? `, ${n(removed)} removed left out` : ''}. Other types only link stories to their parents.`,
  );
  add(
    'sized',
    'Carry an effort',
    `${n(Math.round(sp * 100) / 100)} SP of effort on ${plural(sized.length, 'sized story', 'sized stories')} (of ${n(live.length)} stories)`,
    live.length > 0 && sized.length * 2 < live.length ? 'warn' : 'plain',
  );
  if (cleaning.dateOrder === null) {
    add(
      'dates',
      'Closed dates',
      'none in this file: the burn rate falls back to import history',
      'warn',
    );
  } else {
    add(
      'dates',
      'Closed dates',
      `${n(cleaning.datesRead)} read as ${cleaning.dateOrder === 'month-first' ? 'month/day' : 'day/month'}${cleaning.datesUnreadable > 0 ? `, ${n(cleaning.datesUnreadable)} unreadable` : ''}`,
      cleaning.datesUnreadable > 0 ? 'warn' : 'plain',
    );
  }
  if (cleaning.repaired.length > 0) {
    add(
      'repaired',
      'Rows repaired',
      `${n(cleaning.repaired.length)}: a ";" in the title had split them (${ids(cleaning.repaired)})`,
      'warn',
    );
  }
  if (cleaning.skipped.length > 0) {
    add(
      'skipped',
      'Rows left out',
      `${n(cleaning.skipped.length)} could not be read safely (${ids(cleaning.skipped)})`,
      'warn',
    );
  }
  const people =
    cleaning.notRead.length > 0 ? `Not read: ${cleaning.notRead.join(', ')}` : 'No people columns';
  add(
    'people',
    'People',
    cleaning.emailsRemoved > 0
      ? `${people}. ${plural(cleaning.emailsRemoved, 'email address', 'email addresses')} removed from titles and tags.`
      : `${people}.`,
  );

  const report = matchStories(payload.items, [...names], rules);
  const matched = report.matches.filter((m) => m.nameKey !== null);
  const projects = new Set(matched.map((m) => m.nameKey)).size;
  const unmatched = report.matches.filter((m) => m.rule === 'unmatched').length;
  const byRule = report.tagRules.reduce((t, r) => t + (r.nameKey === null ? 0 : r.stories), 0);
  add(
    'matched',
    'Matched',
    `${plural(matched.length, 'story', 'stories')} to ${plural(projects, 'project')}${byRule > 0 ? `, ${n(byRule)} of them by your tag rules` : ''}`,
  );
  if (report.setAside.stories > 0) {
    add(
      'aside',
      'Set aside',
      `${plural(report.setAside.stories, 'story', 'stories')} your tag rules call not project work`,
    );
  }
  if (unmatched > 0 || report.ambiguous.length > 0) {
    const tagged = unmatched - report.untagged;
    const bits = [
      tagged > 0 ? `${n(tagged)} tagged with no project name` : '',
      report.untagged > 0 ? `${n(report.untagged)} with no tag` : '',
      report.ambiguous.length > 0 ? `${n(report.ambiguous.length)} ambiguous` : '',
    ].filter(Boolean);
    add(
      'unmatched',
      'Not matched',
      `${bits.join(', ')}. The Mapping view lists them after storing.`,
      'warn',
    );
  }
  return lines;
}

/** The review of a plan export. */
export function planReview(payload: PlanExport): ReviewLine[] {
  const tasks = payload.projects.reduce((t, p) => t + p.tasks.length, 0);
  const lines: ReviewLine[] = [
    {
      key: 'plans',
      label: 'Plans',
      value: `${n(payload.projects.length)}, with ${plural(tasks, 'task')}`,
      tone: 'plain',
    },
    { key: 'people', label: 'People', value: 'Owners and leads are not stored.', tone: 'plain' },
  ];
  if (payload.savedAt) {
    lines.push({
      key: 'saved',
      label: 'Saved by the tool',
      value: formatDate(payload.savedAt.slice(0, 10)),
      tone: 'plain',
    });
  }
  if (payload.projects.length === 0) {
    lines.push({
      key: 'empty',
      label: 'Nothing to show',
      value: 'The export holds no plans.',
      tone: 'warn',
    });
  }
  return lines;
}

/** Read, clean and match one file, storing nothing. Never rejects. */
export async function prepareImport(
  kind: SourceKind,
  file: File,
  names: readonly NameRef[],
  rules: readonly TagRule[] = [],
): Promise<PrepareOutcome> {
  try {
    const text = await readText(file);
    if (kind === 'plan') {
      const payload = parsePlanExport(text);
      return {
        ok: true,
        prepared: { kind, sourceLabel: file.name, payload, lines: planReview(payload) },
      };
    }
    const { payload, cleaning } = cleanDevopsCsv(text);
    return {
      ok: true,
      prepared: {
        kind,
        sourceLabel: file.name,
        payload,
        lines: devopsReview(payload, cleaning, names, rules),
      },
    };
  } catch (error) {
    return { ok: false, result: { tone: 'error', message: importErrorMessage(error) } };
  }
}

/** Store a prepared import. Never rejects: every outcome is a message. */
export async function storeImport(
  prepared: PreparedImport,
  importSource: PlanSourcesState['importSource'],
): Promise<ImportResult> {
  const { kind, sourceLabel, payload } = prepared;
  try {
    const outcome = await importSource({ kind, sourceLabel, payload });
    return outcome === 'duplicate'
      ? {
          tone: 'info',
          message: `${IMPORT_COPY[kind].noun} already imported with this content. It is dated today now; nothing else changed.`,
        }
      : { tone: 'success', message: `${IMPORT_COPY[kind].noun} imported from ${sourceLabel}.` };
  } catch (error) {
    return { tone: 'error', message: importErrorMessage(error) };
  }
}

/** Read, parse and upload one file in one go. Never rejects: every outcome is a message. */
export async function importFile(
  kind: SourceKind,
  file: File,
  importSource: PlanSourcesState['importSource'],
): Promise<ImportResult> {
  try {
    const text = await readText(file);
    const payload = kind === 'plan' ? parsePlanExport(text) : parseDevopsCsv(text);
    const outcome = await importSource({ kind, sourceLabel: file.name, payload });
    return outcome === 'duplicate'
      ? {
          tone: 'info',
          message: `${IMPORT_COPY[kind].noun} already imported with this content. It is dated today now; nothing else changed.`,
        }
      : { tone: 'success', message: `${IMPORT_COPY[kind].noun} imported from ${file.name}.` };
  } catch (error) {
    return { tone: 'error', message: importErrorMessage(error) };
  }
}
