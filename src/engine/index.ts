// Public engine barrel. The engine is pure (no React) and returns raw floats;
// rounding is a presentation concern, never done here.

export {
  weekKey,
  parseWeekKey,
  weeksOfMonth,
  quarterWeeks,
  monthLabel,
  weekLabel,
  businessDaysInMonth,
  quarterKeyOf,
  currentQuarterKey,
  defaultQuarter,
  quarterMonths,
  monthShiftToQuarter,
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
  gapBySkillMonth,
  gapTone,
  maxAbsGap,
  tintIntensity,
  tintBucket,
  type GapCell,
} from './gap';

export {
  cellMD,
  computeCost,
  resolveCreditWo,
  type CostBreakdown,
  type ProjectTier,
  type QuarterCost,
  type SowEffective,
} from './cost';

export { computeKpis, biggestDeficits, type Kpis, type MonthFTE } from './kpis';
