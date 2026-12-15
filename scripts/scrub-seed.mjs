// ONE-SHOT. Replace every human-readable string in db/seed.sql with an invented
// one, leaving every number, id, key, date and enum exactly as it was.
//
// The demo seed was populated from the live dataset, so it carried 12 real
// people, 7 real client projects, 9 real skill labels and 2 real SOW codes --
// and src/state/store.ts imports it at module scope, so all of that compiled
// into a client chunk that /_next/static/ serves with no session. See
// scripts/check-seed.mjs.
//
// NUMERICALLY INERT BY CONSTRUCTION. It rewrites named string columns only, by
// position, and asserts afterwards that the multiset of non-string tokens is
// unchanged. The rate card is deliberately NOT touched by this script, because
// touching it is the opposite of inert.
//
// SPENT, AND LEFT UNWIRED ON PURPOSE. It ran once, on 2026-09-10 (948b382), and
// both halves of the job are now done: the names by this script, and the rate
// card by hand on 2026-09-11 (db/seed.sql's rate_config carries the reasoning).
// `npm run check:seed` exits 0, so there is nothing left for it to scrub. It has
// no package.json entry for that reason -- re-running it would rename the
// already-invented names to a second set of invented names, producing a large
// diff, a new seed.generated.json and no improvement whatsoever. Kept because
// db/seedDisclosure.test.ts cites it by name as the provenance of the current
// seed, and because the mapping logic below is the thing to reuse if the demo
// dataset is ever rebuilt from a live one again.
//
// It was also wrong about the size of what it left behind: it said FOUR values,
// and the real count was six. `check:seed` compares for equality, so the
// newFlex pair (395/840 against a live 394/841) read as clean while being a
// rounding of the real rate.
//
// Distinct originals map to distinct replacements, consistently across tables,
// so sow.code stays joinable to project_wo.sow_code. Prints counts only.

import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'db/seed.sql';

/** Column indices holding human-readable text, per table. */
const TEXT_COLUMNS = {
  resource: { name: 2, area: 3 },
  project: { name: 2, description: 3, credit_wo: 11 },
  skill_profile: { name: 2 },
  // `owner` (schema v13) is a PERSON'S NAME, so a seed rebuilt from a live
  // store must have it scrubbed like resource.name. The dates are left as-is.
  sow: { code: 0, label: 2, owner: 5 },
  estimate_row: { role_label: 3 },
  project_wo: { sow_code: 3 },
  // The standard-name list (schema v14) holds project names, and must map
  // through the SAME vocabulary as project.name (ALIAS below), or a standard
  // name would stop matching the project it standardises.
  project_name: { name: 2 },
  // meta is deliberately absent. `app_name` is the product's own name and
  // `period_label` is a domain constant -- neither appears in the live dataset,
  // and `period_label` is a quoted literal in time.ts, cost.ts, period.ts and
  // estimateSplit.ts, so rewriting it silently broke quarter handling.
};

const POOL = {
  'resource.name': [
    'Ada Whitfield',
    'Bruno Castellan',
    'Clara Nyberg',
    'Dmitri Halloran',
    'Elena Fairbrook',
    'Farid Lindqvist',
    'Greta Ashworth',
    'Hugo Marchetti',
    'Ingrid Sollberg',
    'Jonas Pemberton',
    'Karin Oyelaran',
    'Lucas Brennemann',
  ],
  'resource.area': ['Platform', 'Delivery', 'Data', 'Integration', 'Operations'],
  'project.name': [
    'Atlas Consolidation',
    'Beacon Rollout',
    'Cinder Migration',
    'Delta Reporting',
    'Ember Gateway',
    'Fathom Analytics',
    'Girder Refresh',
    'Harbour Onboarding',
  ],
  'project.description': [
    'Consolidate the legacy estate onto one platform.',
    'Roll the new front end out to the remaining markets.',
    'Move the batch pipeline off the retiring host.',
    'Rebuild quarterly reporting on the shared model.',
    'Stand up the partner-facing API gateway.',
    'Extend the analytics layer to the new domains.',
    'Refresh the ageing integration middleware.',
    'Automate onboarding for new internal teams.',
  ],
  'project.credit_wo': ['WO-4101', 'WO-4102', 'WO-4103', 'WO-4104', 'WO-4105', 'WO-4106'],
  // 'skill_profile.name' has no pool of its own: ALIAS folds it into
  // 'estimate_row.role_label', which is the same label space.
  'sow.code': ['SOW-A1', 'SOW-B2', 'SOW-C3', 'SOW-D4'],
  'sow.label': ['Framework Agreement A', 'Framework Agreement B', 'Framework Agreement C'],
  'sow.owner': ['Ava Lindqvist', 'Marco Bellini', 'Noor Halvorsen', 'Tobias Quennell'],
  // Shared by skill_profile.name and estimate_row.role_label (see ALIAS), so it
  // needs an entry for every DISTINCT label across both columns.
  'estimate_row.role_label': [
    'Solution Architect',
    'Senior Engineer',
    'Engineer',
    'Junior Engineer',
    'Data Engineer',
    'Platform Engineer',
    'Test Engineer',
    'Squad Coordinator',
    'Demand Analyst',
    'Release Coordinator',
    'Service Owner',
    'Security Engineer',
    'Integration Engineer',
    'Quality Lead',
    'Automation Engineer',
    'Support Engineer',
    'Technical Writer',
    'Product Owner',
    'Scrum Facilitator',
    'Infrastructure Engineer',
  ],
};

/** Split a SQL tuple body on top-level commas, respecting '' escapes. */
function splitTuple(body) {
  const parts = [];
  let cur = '';
  let inStr = false;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i];
    if (inStr) {
      if (c === "'" && body[i + 1] === "'") {
        cur += "''";
        i += 1;
        continue;
      }
      if (c === "'") inStr = false;
      cur += c;
      continue;
    }
    if (c === "'") {
      inStr = true;
      cur += c;
      continue;
    }
    if (c === ',') {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

const maps = new Map(); // "table.column" -> Map(original -> replacement)

/**
 * Columns that share ONE vocabulary, and so must share one mapping.
 *
 * - project_wo.sow_code is a foreign key onto sow.code.
 * - project_name.name is matched against project.name BY VALUE
 *   (src/derive/projectNames.ts), so the two need one mapping or every
 *   standard name would scrub into an off-list one.
 * - estimate_row.role_label and skill_profile.name are the same label space:
 *   src/domain/roles.ts maps role labels onto skills and several labels
 *   collapse onto one skill, so a value appearing in both columns MUST get the
 *   same replacement. Giving them separate maps handed the same original two
 *   different names and split supplyBySkillMonth from demandBySkillMonth.
 */
const ALIAS = {
  'project_wo.sow_code': 'sow.code',
  'project_name.name': 'project.name',
  'skill_profile.name': 'estimate_row.role_label',
};

function replacement(key, original) {
  const poolKey = ALIAS[key] ?? key;
  if (!maps.has(poolKey)) maps.set(poolKey, new Map());
  const map = maps.get(poolKey);
  if (map.has(original)) return map.get(original);
  const pool = POOL[poolKey];
  if (!pool) throw new Error(`no pool for ${poolKey}`);
  if (map.size >= pool.length) throw new Error(`pool for ${poolKey} exhausted at ${map.size + 1}`);
  const value = pool[map.size];
  map.set(original, value);
  return value;
}

// RUN ONCE. A second run would map the invented names onto DIFFERENT invented
// names -- harmless to the data, ruinous to every test keyed on them. The seed
// is already clean when none of its resource names appear in the live dataset,
// which is exactly what `npm run check:seed` measures.
{
  const live = JSON.parse(readFileSync('data/cockpit-state.json', 'utf8'));
  const seed = JSON.parse(readFileSync('src/state/seed.generated.json', 'utf8'));
  const norm = (v) =>
    String(v ?? '')
      .trim()
      .toLowerCase();
  const names = new Set((live.resources ?? []).map((r) => norm(r.name)));
  const overlap = (seed.resources ?? []).filter((r) => names.has(norm(r.name))).length;
  if (overlap === 0) {
    console.log('seed already scrubbed: no resource name matches the live dataset. Nothing to do.');
    process.exit(0);
  }
}

const original = readFileSync(FILE, 'utf8');
const lines = original.split(/\r?\n/);
let table = null;
let replaced = 0;

const out = lines.map((line) => {
  const header = /^INSERT INTO ([a-z_]+) \(/.exec(line);
  if (header) {
    table = header[1];
    return line;
  }
  const tuple = /^(\s*\()(.*)(\)[,;])\s*$/.exec(line);
  if (!tuple || !table) return line;
  const cols = TEXT_COLUMNS[table];
  if (!cols) return line;

  const parts = splitTuple(tuple[2]);
  for (const [column, index] of Object.entries(cols)) {
    const raw = parts[index];
    if (raw === undefined) continue;
    const trimmed = raw.trim();
    if (trimmed === 'NULL' || !trimmed.startsWith("'")) continue;
    const value = trimmed.slice(1, -1).replace(/''/g, "'");
    const next = replacement(`${table}.${column}`, value);
    parts[index] = raw.replace(trimmed, `'${next.replace(/'/g, "''")}'`);
    replaced += 1;
  }
  return `${tuple[1]}${parts.join(',')}${tuple[3]}`;
});

const result = out.join('\n');

// PROOF OF INERTNESS: every token that is not a quoted string must be identical.
const nonStrings = (text) => text.replace(/'(?:[^']|'')*'/g, "'S'");
if (nonStrings(original) !== nonStrings(result)) {
  console.error('REFUSED: something outside a quoted string changed.');
  process.exit(1);
}

writeFileSync(FILE, result, 'utf8');
console.log(`rewrote ${replaced} string values in ${FILE}`);
for (const [key, map] of [...maps].toSorted())
  console.log(`  ${key.padEnd(26)} ${map.size} distinct`);
console.log('non-string tokens: IDENTICAL');

// ---------------------------------------------------------------------------
// The same names are hardcoded in tests and e2e specs, which key their pinned
// oracle figures BY NAME -- so the seed rewrite orphans them. They are also
// committed real data in their own right. Apply the identical mapping there.
//
// Longest original first: skill labels nest ("Architect" inside "Solution
// Architect"), and replacing the short one first would corrupt the long one.
// ---------------------------------------------------------------------------

// EXACT QUOTED LITERALS ONLY, never a bare substring. Several of these values
// are ordinary English words -- a first pass that replaced substrings rewrote
// prose in README.md and identifiers in cost.ts, time.ts and types.ts, because
// an area name collided with a common noun. Matching `'X'` / "X" / `X` in full
// confines the rewrite to places where the value is DATA: the ROLE_SKILL
// taxonomy, test fixtures keyed by name, and the e2e specs' constants.
//
// Longest first, so a short label nested in a longer one cannot win the race.

const pairs = [...maps.values()]
  .flatMap((map) => [...map])
  .sort((a, b) => b[0].length - a[0].length);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const mask = (s) => '#'.repeat(s.length);
const lookup = new Map();
for (const [from, to] of pairs) {
  if (lookup.has(from) && lookup.get(from) !== to) {
    console.error(`REFUSED: "${mask(from)}" is mapped to two different replacements.`);
    process.exit(1);
  }
  lookup.set(from, to);
}

// ONE regex, ONE pass. Replacing pair-by-pair in a loop lets a later original
// match text an earlier replacement just inserted: "Solution <label>" became
// "Solution Architect", and the pair for "Architect" then rewrote THAT into
// "Solution Demand Analyst". A single global replace never rescans what it
// emitted. Longest alternative first so the engine prefers the longer label.
const SWEEP = new RegExp(`(?<!\\w)(${[...lookup.keys()].map(escape).join('|')})(?!\\w)`, 'g');

const targets = execSync('git ls-files', { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  .filter((f) => /\.(ts|tsx|mjs|md|json|sql)$/.test(f))
  .filter((f) => f !== FILE && f !== 'src/state/seed.generated.json');

let touched = 0;
const residue = [];
for (const file of targets) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  let hits = 0;
  const next = text.replace(SWEEP, (match, _g, offset, whole) => {
    hits += 1;
    const to = lookup.get(match);
    // A BARE object key -- `{ WO05: 163644 }`, how the oracle pins its per-SOW
    // figures. Our replacements contain hyphens and spaces, so `{ SOW-A1: x }`
    // would be a syntax error: quote it.
    const before = whole.slice(0, offset);
    const isBareKey = /^\s*:/.test(whole.slice(offset + match.length)) && /[{,\s]$/.test(before);
    return isBareKey ? `'${to}'` : to;
  });
  if (hits > 0) {
    writeFileSync(file, next, 'utf8');
    touched += 1;
    console.log(`  ${String(hits).padStart(4)} literal(s) rewritten in ${file}`);
  }
  // Anything left is the value appearing OUTSIDE a string literal -- prose in a
  // comment, or embedded in a longer string. Reported, never silently rewritten.
  const left = pairs.reduce((n, [from]) => n + (next.split(from).length - 1), 0);
  if (left > 0) residue.push([file, left]);
}
console.log(`${touched} dependent file(s) updated`);

if (residue.length > 0) {
  console.log('\nREMAINING, outside any string literal -- review by hand:');
  for (const [file, n] of residue) console.log(`  ${String(n).padStart(4)} in ${file}`);
}
