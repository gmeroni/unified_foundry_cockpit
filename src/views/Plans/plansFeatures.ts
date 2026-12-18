// What the Delivery plans page has switched on.
//
// PLANNING IS OFF (2026-12-18). The plan export (the planning tool's HTML), the
// Gantt timeline and the quotation <-> plan links are hidden until a better
// planner is built. Nothing is deleted: `plan_link`, stored plan imports and
// `parsePlanExport` stay, and so do the Timeline and Links views and their
// tests, unreachable. With the flag off the page is the DevOps burn, grouped by
// project name, and the name <-> tag mapping.
//
// One constant rather than an environment variable: whether the page offers a
// planner is a product decision made in code review, not per deployment.

export const PLANNING_ENABLED = false;
