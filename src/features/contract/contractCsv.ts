// The Contract ledger as a CSV: the quarter ledger and the year ledger, long
// format (Section, Line, Contracted, Net pipeline, Total), in euro, and a final
// Portfolio row. EVERY FIGURE IS A FIELD OF THE ContractModel the page renders
// (quarters, contractedNoQuarter, years, noYear, portfolio...), never summed
// again from raw data; contractCsv.test.ts proves the quarter rows and the year
// rows each foot to the on-screen portfolio. "No quarter" and "No year" are the
// residual columns the ledgers print, so the rows foot exactly as the screen does.

import type { CsvCell } from '@/lib/exportCsv';
import type { ContractModel } from './contractModel';

export function contractCsvRows(m: ContractModel): CsvCell[][] {
  const rows: CsvCell[][] = [
    ['Section', 'Line', 'Contracted EUR', 'Net pipeline EUR', 'Total EUR'],
  ];
  for (const q of m.quarters)
    rows.push(['Quarter', q.quarterKey, q.contracted, q.pipeline, q.total]);
  rows.push([
    'Quarter',
    'No quarter',
    m.contractedNoQuarter,
    m.pipelineNoQuarter,
    m.contractedNoQuarter + m.pipelineNoQuarter,
  ]);
  for (const y of m.years) rows.push(['Year', y.label, y.contracted, y.pipeline, y.total]);
  if (m.noYear) {
    rows.push(['Year', 'No year', m.noYear.contracted, m.noYear.pipeline, m.noYear.total]);
  }
  rows.push(['Portfolio', 'Total', m.contracted, m.netPipeline, m.portfolio]);
  return rows;
}

/** 'Q3.26' for one quarter, 'Q3.26 to Q4.27' for the horizon. */
export function contractQuarterLabel(m: ContractModel): string {
  const first = m.quarterKeys[0];
  const last = m.quarterKeys[m.quarterKeys.length - 1];
  return first === last ? first : `${first} to ${last}`;
}
