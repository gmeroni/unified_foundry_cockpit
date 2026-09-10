// Role label -> skill profile mapping.
//
// A domain fact, not seed data. It lived in state/seed.ts, so the Demand grid
// had to import from the SEED DATASET to offer role options — a view reaching
// into fixture data for a domain rule.
//
// Several sheet labels collapse onto one skill (e.g. 'Release Coordinator' and
// 'Quality Lead' both resolve to 'Data Engineer').

export const ROLE_SKILL: Record<string, string> = {
  'Senior Engineer': 'Senior Engineer',
  Engineer: 'Engineer',
  'Junior Engineer': 'Junior Engineer',
  'Solution Architect': 'Solution Architect',
  'Release Coordinator': 'Data Engineer',
  'Quality Lead': 'Data Engineer',
  'Service Owner': 'Test Engineer',
  'Security Engineer': 'Platform Engineer',
  'Integration Engineer': 'Squad Coordinator',
};

/** The role labels offered in the estimate grid, in mapping order. */
export const ROLE_LABELS: string[] = Object.keys(ROLE_SKILL);
