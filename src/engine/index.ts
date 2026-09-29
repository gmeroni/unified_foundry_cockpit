// Public engine barrel. The engine is pure (no React) and returns raw floats;
// rounding is a presentation concern, never done here.
//
// Only what a VIEW needs is re-exported. parseWeekKey, weeksOfMonth,
// quarterWeeks and currentQuarterKey were public with no consumer outside
// src/engine/ and its tests; import them from ./time if you need them.
// CellRateInput, ProjectTier, QuarterCost and SowEffective went the same way
// and for the same reason -- they are cost.ts's own vocabulary, named in its
// signatures but never in a view's; import them from ./cost if you need them.

export {
  weekKey,
  monthLabel,
  weekLabel,
  businessDaysInMonth,
  businessDaysInMonthIndexed,
  indexBusinessDayOverrides,
  quarterKeyOf,
  defaultQuarter,
  quarterMonths,
  monthShiftToQuarter,
  shiftMonth,
  monthsBetween,
  nextMonth,
  prevMonth,
  orderedQuarters,
  fiscalYearOf,
  fiscalYearLabel,
  orderedFiscalYears,
} from './time';

export {
  indexAllocations,
  resourceMonthlyFTE,
  supplyBySkillMonth,
  type SkillMonthCell,
} from './capacity';

export { demandBySkillMonth, estimatedQuartersByProject } from './demand';

export {
  skillMonthRollup,
  gapBySkillMonth,
  gapTone,
  maxAbsGap,
  biggestDeficits,
  type GapCell,
  type SkillMonthRollup,
} from './gap';

export { cellMD, computeCost, resolveCellRate, resolveCreditWo, type CostBreakdown } from './cost';
