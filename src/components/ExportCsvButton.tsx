'use client';

// "Export CSV" for a view whose rows are built in the browser from the model
// the view already renders. The rows are built on CLICK (getRows), so an
// unclicked button costs nothing and the file is always the current state.
// The file name is `UF Cockpit - <View> - <Quarter>.csv` (src/lib/exportCsv.ts).

import { Button, DownloadIcon } from '@/components/ui';
import { csvFilename, downloadCsv, type CsvCell } from '@/lib/exportCsv';

export interface ExportCsvButtonProps {
  view: string;
  quarter: string;
  getRows: () => ReadonlyArray<ReadonlyArray<CsvCell>>;
  label?: string;
  title?: string;
  size?: 'sm' | 'md';
  variant?: 'secondary' | 'ghost';
  disabled?: boolean;
}

export function ExportCsvButton({
  view,
  quarter,
  getRows,
  label = 'Export CSV',
  title,
  size,
  variant = 'secondary',
  disabled,
}: ExportCsvButtonProps) {
  return (
    <Button
      variant={variant}
      size={size}
      disabled={disabled}
      title={title ?? `Download ${view} for ${quarter} as a CSV`}
      onClick={() => downloadCsv(csvFilename(view, quarter), getRows())}
    >
      <DownloadIcon size={14} /> {label}
    </Button>
  );
}
