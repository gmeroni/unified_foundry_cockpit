'use client';

// RosterExportButton -- "Export CSV" on the Weekly roster (RQ-0012): the
// selected quarter's people as `Name;Email;Role`, built by the server
// (app/api/team/roster/export/route.ts), never from the store, because the
// store holds no address and the route decides who may read one.
//
// FETCHED, NOT NAVIGATED. The board export assigns window.location, which
// turns a refusal into a page of JSON. Fetching lets a 401/403 or a failure
// become a toast and leaves the page where it is; the body is saved through an
// object URL the way src/lib/canvasImage.ts saves a PNG.
//
// THE OMITTED-EMAILS TOAST. A caller without Planning settings Edit gets the
// file with the Email column blank and `X-Roster-Emails: omitted`; the toast
// says why, so a blank column is not mistaken for missing data.
//
// GUARDED, NOT DISABLED, against a double click, as Roadmap's PNG button is: a
// disabled button drops focus to <body>.

import { useState } from 'react';
import { Button, DownloadIcon, useToast } from '@/components/ui';
import {
  EMAILS_OMITTED_TOAST,
  EXPORT_FAILED_TOAST,
  EXPORT_REFUSED_TOAST,
  rosterExportUrl,
} from './rosterExport';

function filenameOf(res: Response, quarter: string): string {
  const header = res.headers.get('Content-Disposition') ?? '';
  return /filename="([^"]+)"/.exec(header)?.[1] ?? `team-roster-${quarter}.csv`;
}

function save(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export interface RosterExportButtonProps {
  /** The quarter selected on the page; the file is that quarter's roster. */
  quarter: string;
}

export function RosterExportButton({ quarter }: RosterExportButtonProps) {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await fetch(rosterExportUrl(quarter), { cache: 'no-store' });
      if (res.status === 401 || res.status === 403) {
        toast.show(EXPORT_REFUSED_TOAST, 'error');
        return;
      }
      if (!res.ok) {
        toast.show(EXPORT_FAILED_TOAST, 'error');
        return;
      }
      save(await res.blob(), filenameOf(res, quarter));
      if (res.headers.get('X-Roster-Emails') === 'omitted') {
        toast.show(EMAILS_OMITTED_TOAST, 'info');
      }
    } catch {
      toast.show(EXPORT_FAILED_TOAST, 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Button
      variant="secondary"
      onClick={exportCsv}
      aria-disabled={exporting || undefined}
      title={`Download the ${quarter} roster as a CSV: name, email, role`}
    >
      <DownloadIcon size={14} /> Export CSV
    </Button>
  );
}
