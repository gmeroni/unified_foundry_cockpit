import { describe, expect, it } from 'vitest';
import type { TlBaselineMeta, TlBaselineRow } from '@/domain/timelines';
import { ghostSource } from './ghosts';

const rowOf = (rowId: string): TlBaselineRow => ({
  rowId,
  start: '2026-12-01',
  end: '2026-12-05',
  effortTenths: null,
  status: 'not-started',
  pct: 0,
});
const baselineRows = new Map([['a', rowOf('a')]]);
const previewRows = new Map([['b', rowOf('b')]]);
const baselines: TlBaselineMeta[] = [
  { id: 'k', boardId: 'b1', name: 'Kickoff', createdAt: '2026-12-01T09:00:00.000Z' },
];
const preview = { versionId: 'v1', when: 'Mon 15:10', rows: previewRows };

describe('ghostSource', () => {
  it('prefers the preview over a shown baseline', () => {
    expect(ghostSource({ preview, baselineRows, baselines }, 'k')).toEqual({
      label: 'Version of Mon 15:10',
      rows: previewRows,
    });
  });

  it('falls back to the shown baseline', () => {
    expect(ghostSource({ preview: null, baselineRows, baselines }, 'k')).toEqual({
      label: 'Baseline \u201cKickoff\u201d',
      rows: baselineRows,
    });
  });

  it('shows no ghosts without either', () => {
    expect(ghostSource({ preview: null, baselineRows: null, baselines }, 'k')).toBeNull();
  });

  it('shows no baseline ghosts when no baseline is picked', () => {
    expect(ghostSource({ preview: null, baselineRows, baselines }, null)).toBeNull();
  });
});
