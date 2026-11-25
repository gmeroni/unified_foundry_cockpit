import { describe, expect, it } from 'vitest';
import { projectWoSummary } from './projectWo';

const wo = (woByQuarter: Record<string, string>) => ({ woByQuarter });

describe('projectWoSummary', () => {
  it('returns one code when every quarter is on the same Work Order', () => {
    expect(projectWoSummary(wo({ 'Q3.26': 'WO06', 'Q4.26': 'WO06' }), ['Q3.26', 'Q4.26'])).toEqual({
      codes: ['WO06'],
      pipelineQuarters: [],
    });
  });

  it('returns two codes in quarter order, not map-key order', () => {
    const project = wo({ 'Q4.26': 'WO05', 'Q3.26': 'WO04' });
    expect(projectWoSummary(project, ['Q3.26', 'Q4.26']).codes).toEqual(['WO04', 'WO05']);
  });

  it('is empty, with every quarter listed, for a project that is all pipeline', () => {
    expect(projectWoSummary(wo({}), ['Q3.26', 'Q4.26'])).toEqual({
      codes: [],
      pipelineQuarters: ['Q3.26', 'Q4.26'],
    });
  });

  it('names the uncontracted tail beside the code it follows', () => {
    expect(projectWoSummary(wo({ 'Q3.26': 'WO04' }), ['Q3.26', 'Q4.26', 'Q1.27'])).toEqual({
      codes: ['WO04'],
      pipelineQuarters: ['Q4.26', 'Q1.27'],
    });
  });

  it('keeps a code once when it returns after another', () => {
    const project = wo({ 'Q3.26': 'WO04', 'Q4.26': 'WO05', 'Q1.27': 'WO04' });
    expect(projectWoSummary(project, ['Q3.26', 'Q4.26', 'Q1.27']).codes).toEqual(['WO04', 'WO05']);
  });

  it('ignores a code on a quarter the project does not span', () => {
    const project = wo({ 'Q3.26': 'WO04', 'Q2.26': 'WO03' });
    expect(projectWoSummary(project, ['Q3.26'])).toEqual({
      codes: ['WO04'],
      pipelineQuarters: [],
    });
  });

  it('treats an empty string as no Work Order', () => {
    expect(projectWoSummary(wo({ 'Q3.26': '' }), ['Q3.26']).codes).toEqual([]);
  });

  it('carries a long code whole', () => {
    expect(projectWoSummary(wo({ 'Q3.26': 'SOW-2026-A1-EXT' }), ['Q3.26']).codes).toEqual([
      'SOW-2026-A1-EXT',
    ]);
  });
});
