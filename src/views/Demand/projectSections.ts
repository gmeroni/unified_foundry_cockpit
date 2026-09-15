// Which section the Project Estimates list files a project under, for ONE quarter.
//
// A SEPARATE FILE FOR A SMALL FUNCTION, following src/views/Capacity/areaSections.ts
// and for the same reason: the version of this that lives inline in a view is a
// filter, and a filter that does not cover its input drops rows silently.
//
// THE PARTITION MUST BE TOTAL, and the case that makes it non-obvious is a project
// with NO ESTIMATES AT ALL. The Demand view's quarter scope admits one on purpose
// -- `!qs || qs.size === 0` in `inSelectedQuarter` -- so that a project you have
// just added, which by definition has no priced cell anywhere, is visible enough
// to build up. Such a project is not contracted (no WO), is not pipeline (no
// priced cell this quarter) and is not descoped. Three independent `.filter()`
// passes would therefore render it nowhere while `N of M` and "across N projects
// in view" both kept counting it, and `handleAddProject`'s scroll-and-focus would
// no-op against an element that was never rendered. `unpriced` is that project's
// home, and `partitionBySection` asserts the buckets add up rather than trusting
// the reader to notice.
//
// PER QUARTER, NOT PER PROJECT. `woByQuarter` records contracting one quarter at a
// time, so a project contracted for Q3.26 with an uncontracted Q4.26 tail is
// Contracted here and Pipeline there -- the same rule the Demand filter states at
// its `if (filter === 'contracted')` branch and the same one `computeCost` uses to
// split a project's cost between its WO and the pipeline. A project-level status
// cannot express this; src/state/migrations.ts removed two that tried.

import type { Project } from '@/domain/types';
import { isContractedIn } from '@/derive/project';

export type EstimateSection = 'contracted' | 'pipeline' | 'descoped' | 'unpriced';

/** Display order. Contracted money first, then what is still being chased. */
export const SECTION_ORDER: readonly EstimateSection[] = [
  'contracted',
  'pipeline',
  'descoped',
  'unpriced',
];

/**
 * Section headings. Deliberately plain nouns matching the words the rest of the
 * app already uses on its chips and in its filter ("Pipeline (uncontracted)",
 * `chip--contracted`), so the page does not introduce a fourth vocabulary.
 */
export const SECTION_LABEL: Record<EstimateSection, string> = {
  contracted: 'Contracted',
  pipeline: 'Pipeline',
  descoped: 'Descoped',
  unpriced: 'Not yet priced',
};

/** One-line explanation under each heading — what membership actually means. */
export const SECTION_HINT: Record<EstimateSection, string> = {
  contracted: 'On a Work Order for this quarter.',
  pipeline: 'Estimated for this quarter, not yet on a Work Order.',
  descoped: 'Removed from scope. Excluded from demand and cost.',
  unpriced: 'No effort priced yet.',
};

type Sectionable = Pick<Project, 'descoped' | 'woByQuarter'>;

/**
 * The section a project belongs to for `quarterKey`.
 *
 * `estimatedQuarters` is that project's entry from `estimatedQuartersByProject`
 * (src/engine/demand.ts) — the quarters it has a priced (fte > 0) cell in.
 * Passed in rather than recomputed so this stays pure and the view keeps its
 * single memo over the whole estimate table.
 *
 * DESCOPED WINS over a Work Order. A descoped project can still carry the
 * `woByQuarter` entry it had before it was cut, and the engine already treats
 * descoped as total: zero demand, zero cost. Filing it under Contracted would
 * put money-shaped scope in the section that means "we are being paid for this".
 */
export function sectionOf(
  project: Sectionable,
  quarterKey: string,
  estimatedQuarters: ReadonlySet<string> | undefined,
): EstimateSection {
  if (project.descoped) return 'descoped';
  if (isContractedIn(project, quarterKey)) return 'contracted';
  if (estimatedQuarters?.has(quarterKey)) return 'pipeline';
  return 'unpriced';
}

export interface ProjectSection<T> {
  section: EstimateSection;
  label: string;
  hint: string;
  projects: T[];
}

/**
 * Split `projects` into sections, in SECTION_ORDER, omitting the empty ones.
 *
 * Every input lands in exactly one output bucket: this is one pass that assigns,
 * not several passes that each test. `projectSections.test.ts` pins the sum.
 * Input order is preserved within each bucket, so the caller's sort survives.
 */
export function partitionBySection<T extends Sectionable & { id: string }>(
  projects: ReadonlyArray<T>,
  quarterKey: string,
  estimatedByProject: ReadonlyMap<string, Set<string>>,
): ProjectSection<T>[] {
  const buckets = new Map<EstimateSection, T[]>();
  for (const project of projects) {
    const section = sectionOf(project, quarterKey, estimatedByProject.get(project.id));
    const bucket = buckets.get(section);
    if (bucket) bucket.push(project);
    else buckets.set(section, [project]);
  }
  return SECTION_ORDER.filter((s) => buckets.has(s)).map((section) => ({
    section,
    label: SECTION_LABEL[section],
    hint: SECTION_HINT[section],
    projects: buckets.get(section) as T[],
  }));
}
