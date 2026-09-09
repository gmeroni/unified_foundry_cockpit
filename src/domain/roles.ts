// Role label -> skill profile mapping.
//
// A domain fact, not seed data. It lived in state/seed.ts, so the Demand grid
// had to import from the SEED DATASET to offer role options — a view reaching
// into fixture data for a domain rule.
//
// Several sheet labels collapse onto one skill (e.g. 'Functional Analyst' and
// 'Functional Consultants' both resolve to 'Functional').

export const ROLE_SKILL: Record<string, string> = {
  'Program Director': 'Program Director',
  'Change Manager': 'Change Manager',
  SME: 'SME',
  'Delivery Lead': 'Delivery Lead',
  'Functional Analyst': 'Functional',
  'Functional Consultants': 'Functional',
  'Data Visualization Experts': 'Data Viz',
  'Data Engineers': 'Data Eng',
  'Web Developer': 'Web App',
};

/** The role labels offered in the estimate grid, in mapping order. */
export const ROLE_LABELS: string[] = Object.keys(ROLE_SKILL);
