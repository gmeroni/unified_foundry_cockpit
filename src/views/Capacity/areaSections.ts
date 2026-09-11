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
