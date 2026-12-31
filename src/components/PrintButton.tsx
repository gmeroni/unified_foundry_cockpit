'use client';

// "Print" for a view that has a print layout (src/styles/print.css). The PDF is
// named `UF Cockpit - <View> - <Quarter>` like the CSV exports.

import { Button, PrintIcon } from '@/components/ui';
import { printPage } from '@/lib/printPage';

export function PrintButton({ view, quarter }: { view: string; quarter: string }) {
  return (
    <Button
      variant="secondary"
      title={`Print ${view} for ${quarter} as a one-page summary, or save it as a PDF`}
      onClick={() => printPage(`UF Cockpit - ${view} - ${quarter}`)}
    >
      <PrintIcon size={14} /> Print
    </Button>
  );
}
