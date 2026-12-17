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

import type { PlanImportErrorCode, SourceKind } from '@/domain/plan';
import { parseDevopsCsv } from '@/plans/parseDevopsCsv';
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
    says: 'Brings the effort in man-days, so the page can count burned work against each quotation.',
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

/** Read, parse and upload one file. Never rejects: every outcome is a message. */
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
