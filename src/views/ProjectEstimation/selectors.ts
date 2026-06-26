import type {
  DemandLine,
  ID,
  MonthKey,
  ResourceClass,
} from '../../domain/types';

/** Default class for a row with no existing demand lines. */
export const DEFAULT_ROW_CLASS: ResourceClass = 'Flex';

/** Demand lines for a single project, indexed by `skillId|monthKey`. */
export function indexProjectLines(
  lines: DemandLine[],
  projectId: ID,
): Map<string, DemandLine> {
  const map = new Map<string, DemandLine>();
  for (const l of lines) {
    if (l.projectId !== projectId) continue;
    map.set(cellKey(l.skillProfileId, l.monthKey), l);
  }
  return map;
}

export function cellKey(skillProfileId: ID, monthKey: MonthKey): string {
  return `${skillProfileId}|${monthKey}`;
}

/**
 * The class of a (project, skill) row: the `demandClass` of any existing line
 * for that skill, else the default. All cells in a row share one class, so the
 * first match is authoritative.
 */
export function rowClass(
  cells: Map<string, DemandLine>,
  skillProfileId: ID,
): ResourceClass {
  for (const line of cells.values()) {
    if (line.skillProfileId === skillProfileId) return line.demandClass;
  }
  return DEFAULT_ROW_CLASS;
}

/** Existing demand lines for one (project, skill) row. */
export function rowLines(
  cells: Map<string, DemandLine>,
  skillProfileId: ID,
): DemandLine[] {
  const out: DemandLine[] = [];
  for (const line of cells.values()) {
    if (line.skillProfileId === skillProfileId) out.push(line);
  }
  return out;
}
