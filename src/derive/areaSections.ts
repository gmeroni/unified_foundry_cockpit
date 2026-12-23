// Which area sections the Capacity view renders, and in what order.
//
// A FOUR-LINE FUNCTION WITH ITS OWN FILE, because the version inlined in the
// view was a filter and the filter hid a real dataset. It read
//
//   AREAS.filter((a) => roster.some((r) => r.area === a))
//
// so an area absent from that constant produced no section at all. When the seed
// scrub renamed Governance/Execution to Platform/Delivery, the live store -- 15
// people, every one of them on the old two names -- matched nothing: the view
// rendered its Headcount tile reading 15 above ZERO grids. Not the empty state,
// which requires an empty roster, but a map over an empty section list. Every
// weekly cell was still in the database and not one of them was reachable.
//
// `Area` is a deliberately open string. src/domain/period.ts says why in as many
// words -- "so a new area is data, not code" -- so a view that can only render
// the areas it has a constant for contradicts its own type, and does it
// silently. The rule here is the inverse: the DATA decides which sections exist,
// and the constant only decides what order the ones it knows about come in.

import type { Area } from '@/domain/types';

/**
 * Every area present in `roster`: the ones `order` lists first, in that order,
 * then anything else alphabetically so it is visible rather than invisible.
 *
 * Sorting the remainder rather than leaving it in roster order is deliberate:
 * roster order would make the section layout depend on which person happens to
 * be first, so adding a colleague could reshuffle the page.
 */
export function areaSections(
  order: ReadonlyArray<Area>,
  roster: ReadonlyArray<{ area: Area }>,
): Area[] {
  const present = new Set(roster.map((r) => r.area));
  const known = order.filter((a) => present.has(a));
  const unknown = [...present].filter((a) => !order.includes(a)).sort();
  return [...known, ...unknown];
}

/**
 * One section's people, in the order its grid lists them: clustered by skill
 * (in skill display order), then by their position in `roster`, so same-skill
 * people sit together under the grid's skill band. Stable for equal skills.
 */
export function sectionPeople<T extends { area: Area }>(
  area: Area,
  roster: ReadonlyArray<T>,
  skillOrder: (person: T) => number,
): T[] {
  return roster
    .map((person, index) => ({ person, index }))
    .filter(({ person }) => person.area === area)
    .sort((a, b) => skillOrder(a.person) - skillOrder(b.person) || a.index - b.index)
    .map(({ person }) => person);
}

/**
 * The whole roster flattened in the order the page shows it: section by section
 * (`areaSections`), each section in `sectionPeople` order. The roster export
 * (RQ-0012) reads this so the file lists people as the grids do.
 */
export function gridOrder<T extends { area: Area }>(
  order: ReadonlyArray<Area>,
  roster: ReadonlyArray<T>,
  skillOrder: (person: T) => number,
): T[] {
  return areaSections(order, roster).flatMap((area) => sectionPeople(area, roster, skillOrder));
}

/**
 * The areas the Add form offers: every area the engagement actually uses, in
 * the same order the page renders its sections, then any name in `order` that
 * nobody is on yet.
 *
 * The same constant-standing-in-for-the-data bug as above, on the WRITE side.
 * The form's dropdown was `AREAS.map(...)`, so against the live store it
 * offered Platform and Delivery -- the two areas not one of the fifteen people
 * is on -- and there was no way through the UI to put a new colleague on
 * Governance or Execution alongside the rest of the team. Adding someone
 * opened a third section instead of joining an existing one.
 *
 * Takes every resource rather than the quarter's roster on purpose: staffing
 * the first person into a fresh quarter must still offer the areas the
 * engagement uses, and that quarter's roster is empty by definition.
 */
export function areaOptions(
  order: ReadonlyArray<Area>,
  resources: ReadonlyArray<{ area: Area }>,
): Area[] {
  const inUse = areaSections(order, resources);
  return [...inUse, ...order.filter((a) => !inUse.includes(a))];
}
