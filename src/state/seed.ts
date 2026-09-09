// The demo dataset the app starts from, and what "Reset to seed" restores.
//
// THE DATA LIVES IN SQL. db/seed.sql is the source of record; it is what a new
// data/cockpit.db is populated with, using the same schema the live store uses.
// The browser cannot execute SQL, so `npm run gen:seed` renders that file into
// the committed fixture imported below. db/seed.test.ts fails if the two ever
// disagree, and data/README.md walks the whole chain.
//
// This file used to hold a 320-line SECOND copy of the dataset as literal tables
// -- the only complete dataset committed to the repo, which is why a fresh clone
// mistook it for the real data. It is now a loader.

import type { AppState } from '@/domain/types';
import fixture from './seed.generated.json';

/**
 * A fresh copy of the seed snapshot.
 *
 * Deep-cloned per call: the fixture is a module-level object and the store
 * mutates immutably but callers (tests especially) must not share one instance.
 *
 * Deterministic, unlike the literal tables it replaces -- the same ids every
 * time, so two `seedState()` calls are comparable and a reset is reproducible.
 * The ids are readable slugs (`prj-01`, `row-07`) rather than nanoids, which
 * also makes db/seed.sql diffable.
 */
export function seedState(): AppState {
  return structuredClone(fixture) as AppState;
}
