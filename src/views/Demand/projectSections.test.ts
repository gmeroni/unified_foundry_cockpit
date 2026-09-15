// The Project Estimates list's sections.
//
// The test that matters most here is the LAST one. Three of these could pass
// while the page still dropped a project on the floor, because "is this project
// contracted / pipeline / descoped" is three questions and a project that
// answers no to all three has to land somewhere anyway. `partitionBySection`
// assigns rather than tests, and the totality case is what pins that.

import { describe, expect, it } from 'vitest';
import { fxProject } from '@/test/fixtures';
import { partitionBySection, sectionOf, SECTION_ORDER } from './projectSections';

const Q3 = 'Q3.26';
const Q4 = 'Q4.26';

/** `estimatedQuartersByProject`-shaped input, spelled out per test. */
function estimatedIn(entries: Record<string, string[]>): Map<string, Set<string>> {
  return new Map(Object.entries(entries).map(([id, qs]) => [id, new Set(qs)]));
}

describe('sectionOf', () => {
  it('files a project with a Work Order for the quarter under contracted', () => {
    const p = fxProject('p', { woByQuarter: { [Q3]: 'SOW-A1' } });
    expect(sectionOf(p, Q3, new Set([Q3]))).toBe('contracted');
  });

  it('files an estimated quarter with no Work Order under pipeline', () => {
    const p = fxProject('p');
    expect(sectionOf(p, Q3, new Set([Q3]))).toBe('pipeline');
  });

  it('files a descoped project under descoped even when it still carries a WO', () => {
    // A project is usually cut AFTER it was priced, so the WO assignment it had
    // outlives the descoping. Reading the WO first would file removed scope
    // under the heading that means "we are being paid for this".
    const p = fxProject('p', { descoped: true, woByQuarter: { [Q3]: 'SOW-A1' } });
    expect(sectionOf(p, Q3, new Set([Q3]))).toBe('descoped');
  });

  it('files a project with no priced cell anywhere under unpriced', () => {
    // What `addProject` creates. The Demand view's quarter scope admits it on
    // purpose so it can be built up, so the partition has to have a home for it.
    expect(sectionOf(fxProject('p'), Q3, undefined)).toBe('unpriced');
    expect(sectionOf(fxProject('p'), Q3, new Set())).toBe('unpriced');
  });

  it('answers PER QUARTER for a project contracted in one and not the next', () => {
    // The case a project-level status field cannot express, and the reason
    // migrations v2 and v4 deleted the two that tried: a project contracted for
    // Q3 with an uncontracted Q4 tail is genuinely both, one quarter at a time.
    const p = fxProject('p', {
      estimateMonths: ['2026-07', '2026-10'],
      woByQuarter: { [Q3]: 'SOW-A1' },
    });
    const estimated = new Set([Q3, Q4]);
    expect(sectionOf(p, Q3, estimated)).toBe('contracted');
    expect(sectionOf(p, Q4, estimated)).toBe('pipeline');
  });
});

describe('partitionBySection', () => {
  it('returns sections in SECTION_ORDER and omits the empty ones', () => {
    const projects = [
      fxProject('pipe'),
      fxProject('cut', { descoped: true }),
      fxProject('wo', { woByQuarter: { [Q3]: 'SOW-A1' } }),
    ];
    const sections = partitionBySection(
      projects,
      Q3,
      estimatedIn({ pipe: [Q3], cut: [Q3], wo: [Q3] }),
    );
    expect(sections.map((s) => s.section)).toEqual(['contracted', 'pipeline', 'descoped']);
    expect(sections.every((s) => s.projects.length > 0)).toBe(true);
  });

  it('preserves the input order within a section, so the caller owns the sort', () => {
    const projects = [fxProject('b'), fxProject('a'), fxProject('c')];
    const [pipeline] = partitionBySection(projects, Q3, estimatedIn({ a: [Q3], b: [Q3], c: [Q3] }));
    expect(pipeline.projects.map((p) => p.id)).toEqual(['b', 'a', 'c']);
  });

  it('carries a label and a hint for every section it emits', () => {
    const sections = partitionBySection([fxProject('p')], Q3, estimatedIn({ p: [Q3] }));
    expect(sections[0].label).toBeTruthy();
    expect(sections[0].hint).toBeTruthy();
  });

  it('is TOTAL: every project lands in exactly one section', () => {
    // The regression this file exists for. `unpriced` is the one that is easy to
    // leave out, and leaving it out does not throw — it renders a page whose
    // "N of M" counter and "across N projects in view" caption both count a card
    // that is nowhere on screen, and whose newly-added project is never scrolled
    // to because the element was never rendered.
    const projects = [
      fxProject('contracted', { woByQuarter: { [Q3]: 'SOW-A1' } }),
      fxProject('pipeline'),
      fxProject('descoped', { descoped: true }),
      fxProject('brand-new'), // no estimates at all — the awkward one
      fxProject('descoped-with-wo', { descoped: true, woByQuarter: { [Q3]: 'SOW-A1' } }),
    ];
    const sections = partitionBySection(
      projects,
      Q3,
      estimatedIn({ contracted: [Q3], pipeline: [Q3], descoped: [Q3], 'descoped-with-wo': [Q3] }),
    );

    const placed = sections.flatMap((s) => s.projects.map((p) => p.id));
    expect(placed).toHaveLength(projects.length);
    expect(new Set(placed)).toEqual(new Set(projects.map((p) => p.id)));
    expect(sections.reduce((n, s) => n + s.projects.length, 0)).toBe(projects.length);
    expect(sections.map((s) => s.section)).toEqual([
      'contracted',
      'pipeline',
      'descoped',
      'unpriced',
    ]);
  });

  it('places every section it can emit somewhere in SECTION_ORDER', () => {
    // Guards the pairing: a new EstimateSection added to the type but not to
    // SECTION_ORDER would silently never render.
    const sections = partitionBySection(
      [
        fxProject('a', { woByQuarter: { [Q3]: 'SOW-A1' } }),
        fxProject('b'),
        fxProject('c', { descoped: true }),
        fxProject('d'),
      ],
      Q3,
      estimatedIn({ a: [Q3], b: [Q3], c: [Q3] }),
    );
    expect(sections.map((s) => s.section)).toEqual([...SECTION_ORDER]);
  });

  it('returns nothing for an empty list', () => {
    expect(partitionBySection([], Q3, new Map())).toEqual([]);
  });
});
