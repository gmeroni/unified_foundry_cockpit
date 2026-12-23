// The one error both importers throw. Its `code` is the whole message the
// import UI needs: the view maps codes to sentences, and `detail` only ever
// names a COLUMN, never a cell value -- an extract carries client staff names,
// and an error string is the easiest way for one to leak into a toast, a log
// or a screenshot.

import type { PlanImportErrorCode, PlanImportErrorShape } from '@/domain/plan';

export class PlanImportError extends Error implements PlanImportErrorShape {
  readonly code: PlanImportErrorCode;
  readonly detail?: string;

  constructor(code: PlanImportErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'PlanImportError';
    this.code = code;
    if (detail !== undefined) this.detail = detail;
  }
}

export function isPlanImportError(value: unknown): value is PlanImportError {
  return value instanceof PlanImportError;
}
