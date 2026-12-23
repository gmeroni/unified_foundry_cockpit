// The roster export's address and messages (RQ-0012), apart from the button so
// RosterExportButton.tsx exports only a component (fast refresh) and the test
// can read the exact strings.

export const EMAILS_OMITTED_TOAST = 'Emails left out: reading them needs Planning settings Edit.';
export const EXPORT_REFUSED_TOAST = 'You do not have access to export this roster.';
export const EXPORT_FAILED_TOAST = 'The roster did not download. Try again.';

export function rosterExportUrl(quarter: string): string {
  return `/api/team/roster/export?quarter=${encodeURIComponent(quarter)}`;
}
