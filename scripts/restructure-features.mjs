#!/usr/bin/env node
// Feature-folder restructure codemod (plan Appendix E, E-F).
//
// Moves src/views/** into src/features/<url-segment>/**, plus a handful of
// kernel moves, and rewrites every reference to a moved file: import and
// export-from sites, import(), vi.mock / vi.importActual, `typeof import`,
// `new URL(…, import.meta.url)`, CSS @import / url(), and path mentions in
// strings, comments, JSX text, JSONC and docs. File names never change, except
// the `.node` infix (R6) on src files that import a Node built-in.
//
//   node scripts/restructure-features.mjs plan         graph, rules, checks, map + map SHA
//   node scripts/restructure-features.mjs move         commit 1: pure git mv (bisect skip)
//   node scripts/restructure-features.mjs rewrite      commit 2: references + prettier
//   node scripts/restructure-features.mjs verify       V1–V8
//   node scripts/restructure-features.mjs fix-branch   replay the map on a branch cut before the move
//
// Uses only the repo's own typescript, postcss and prettier. The map lives in
// <git-dir>/restructure-map.json while the restructure runs (so it does not
// dirty the tree) and is committed as scripts/restructure-map.json afterwards,
// which is where fix-branch reads it from.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import ts from 'typescript';
import postcss from 'postcss';
import * as prettier from 'prettier';

const ROOT = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
process.chdir(ROOT);
const GIT_DIR = path.resolve(
  execFileSync('git', ['rev-parse', '--git-dir'], { encoding: 'utf8' }).trim(),
);
const RUN_MAP = path.join(GIT_DIR, 'restructure-map.json');
const COMMITTED_MAP = 'scripts/restructure-map.json';

// ---------------------------------------------------------------- the rules

/** E-F.1: views/<X> → features/<segment>. */
const VIEW_PREFIX = {
  Team: 'features/team',
  Cockpit: 'features/team/gap',
  Capacity: 'features/team/roster',
  Demand: 'features/demand',
  Roadmap: 'features/roadmap',
  Contract: 'features/contract',
  Data: 'features/data',
  Plans: 'features/plans',
  PlansSettings: 'features/plans/settings',
  Timelines: 'features/timelines',
  PlanningSettings: 'components/topnav',
};

/** R0: the top-level src entries that may exist today. */
const KNOWN_TOP = new Set([
  'browser-env.d.ts',
  'components',
  'derive',
  'domain',
  'engine',
  'lib',
  'plans',
  'state',
  'styles',
  'test',
  'views',
]);

/** R4: never moved by R5. */
const R4_STAY = [
  /^src\/domain\//,
  /^src\/styles\//,
  /^src\/test\//,
  /^src\/components\/ui\//,
  /^src\/components\/topnav\//,
  /^src\/state\/slices\//,
  /^src\/browser-env\.d\.ts$/,
];

/** R5 fixpoint, pinned. Any difference aborts. */
const R5_PINS = {
  'src/components/TimelinesShell.tsx': 'src/features/timelines/TimelinesShell.tsx',
  'src/components/TimelinesShell.test.tsx': 'src/features/timelines/TimelinesShell.test.tsx',
  'src/derive/projectWo.ts': 'src/features/demand/projectWo.ts',
  'src/derive/projectWo.test.ts': 'src/features/demand/projectWo.test.ts',
  'src/lib/tint.ts': 'src/features/demand/tint.ts',
  'src/lib/useDebouncedValue.ts': 'src/features/demand/useDebouncedValue.ts',
  'src/state/planSources.ts': 'src/features/plans/state/planSources.ts',
};

/** Files the rewrite never edits (history, generated, vendor). */
const NEVER_EDIT = [
  /^db\/migrations\//,
  /^docs\/audits\//,
  /^docs\/history\//,
  /^PROGRESS\.md$/,
  /^Knowledge\//,
  /^design\/mockups\//,
  /\.generated\./,
  /^db\/seed\.sql$/,
  /(^|\/)package-lock\.json$/,
  /^skills-lock\.json$/,
  /^vendor-docs\//,
  /^\.agents\//,
  /^\.claude\/worktrees\//,
  /^scripts\/restructure-features\.mjs$/,
  /^scripts\/restructure-map\.json$/,
];
const isNeverEdit = (f) =>
  NEVER_EDIT.some((r) => r.test(f)) ||
  (f.startsWith('.claude/skills/') && !f.startsWith('.claude/skills/wo-check/'));

const CODE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const TEXT_EXT =
  /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|css|json|jsonc|md|mdx|html|yml|yaml|cmd|txt|sql|example)$/;
const RESOLVE_EXT = ['.ts', '.tsx', '.mts', '.d.ts', '.mjs', '.js', '.cjs', '.css', '.json'];
const NODE_BUILTIN = /^(node:|fs$|fs\/|path$|path\/|url$)/;
const TEST_RE = /\.test\.(ts|tsx)$/;

// ---------------------------------------------------------------- helpers

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
const die = (msg) => {
  console.error(`restructure: ABORT: ${msg}`);
  process.exit(1);
};
const posix = path.posix;
const kebab = (seg) =>
  /[A-Z]/.test(seg) ? seg.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase() : seg;
const read = (f) => fs.readFileSync(f, 'utf8');
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function trackedFiles() {
  return git('ls-files', '-z')
    .split('\0')
    .filter(Boolean)
    .filter((f) => fs.existsSync(f));
}

/** Resolve a specifier written in `from` against a file universe. */
function resolveSpec(from, spec, universe) {
  const [bare] = spec.split('?');
  let base;
  if (bare.startsWith('@/')) base = 'src/' + bare.slice(2);
  else if (bare.startsWith('./') || bare.startsWith('../'))
    base = posix.join(posix.dirname(from), bare);
  else return null;
  base = posix.normalize(base);
  if (universe.has(base)) return { file: base, form: 'exact' };
  for (const e of RESOLVE_EXT) if (universe.has(base + e)) return { file: base + e, form: 'noext' };
  for (const e of RESOLVE_EXT)
    if (universe.has(base + '/index' + e)) return { file: base + '/index' + e, form: 'index' };
  return { file: null, base };
}

const stripExt = (f) => f.replace(/(\.d)?\.(ts|tsx|mts|mjs|js|cjs|css|json)$/, '');

/** Write a specifier for `target`, seen from `from`, in the style of `orig`. */
function emitSpec(from, target, orig, form) {
  const query = orig.includes('?') ? orig.slice(orig.indexOf('?')) : '';
  let t = target;
  if (form === 'index') t = posix.dirname(target);
  else if (form === 'noext') t = stripExt(target);
  let out;
  if (orig.startsWith('@/')) out = '@/' + t.replace(/^src\//, '');
  else {
    out = posix.relative(posix.dirname(from), t);
    if (!out.startsWith('.')) out = './' + out;
  }
  return out + query;
}

/** Every module-specifier site in a code file: {start,end,text,typeOnly,kind}. */
function codeSites(file, text) {
  const kind = /\.(tsx|jsx)$/.test(file)
    ? ts.ScriptKind.TSX
    : /\.(ts|mts|cts)$/.test(file)
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const sites = [];
  const add = (lit, typeOnly, k) => {
    if (lit && (ts.isStringLiteral(lit) || ts.isNoSubstitutionTemplateLiteral(lit)))
      sites.push({
        start: lit.getStart(sf) + 1,
        end: lit.getEnd() - 1,
        text: lit.text,
        typeOnly,
        kind: k,
      });
  };
  const visit = (n) => {
    if (ts.isImportDeclaration(n)) {
      const c = n.importClause;
      const typeOnly =
        !!c &&
        (c.isTypeOnly ||
          (!c.name &&
            c.namedBindings &&
            ts.isNamedImports(c.namedBindings) &&
            c.namedBindings.elements.length > 0 &&
            c.namedBindings.elements.every((e) => e.isTypeOnly)));
      add(n.moduleSpecifier, typeOnly, 'import');
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier) {
      add(n.moduleSpecifier, n.isTypeOnly, 'export');
    } else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument)) {
      add(n.argument.literal, true, 'typeof-import');
    } else if (ts.isCallExpression(n)) {
      const callee = n.expression.getText(sf);
      if (n.expression.kind === ts.SyntaxKind.ImportKeyword) add(n.arguments[0], false, 'dynamic');
      else if (/^vi\.(mock|doMock|unmock|doUnmock|importActual|importMock)$/.test(callee))
        add(n.arguments[0], false, 'vi');
      else if (callee === 'require') add(n.arguments[0], false, 'require');
    } else if (
      ts.isNewExpression(n) &&
      n.expression.getText(sf) === 'URL' &&
      n.arguments?.length === 2 &&
      n.arguments[1].getText(sf) === 'import.meta.url'
    ) {
      add(n.arguments[0], false, 'url');
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return sites;
}

/** CSS @import and url() sites. */
function cssSites(file, text) {
  const sites = [];
  let root;
  try {
    root = postcss.parse(text, { from: file });
  } catch {
    return sites;
  }
  const grab = (s) => {
    const re = /url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3/g;
    let m;
    const out = [];
    while ((m = re.exec(s))) out.push(m[2] ?? m[4]);
    return out;
  };
  root.walkAtRules('import', (r) => {
    const [first] = grab(r.params);
    if (first) sites.push({ text: first, typeOnly: false, kind: 'css-import' });
  });
  root.walkDecls((d) => {
    if (!d.value.includes('url(')) return;
    for (const u of grab(d.value))
      if (!/^(data:|https?:|#)/.test(u)) sites.push({ text: u, typeOnly: false, kind: 'css-url' });
  });
  return sites;
}

/** Map a CSS specifier the same way as code (relative only; css has no `@/`). */
function graphOf(files, universe, readFile = read) {
  const edges = [];
  const unresolved = [];
  for (const f of files) {
    if (!(CODE_EXT.test(f) || f.endsWith('.css'))) continue;
    if (
      f.startsWith('vendor-docs/') ||
      f.startsWith('.agents/') ||
      f.startsWith('design/mockups/vendor')
    )
      continue;
    const text = readFile(f);
    const sites = f.endsWith('.css') ? cssSites(f, text) : codeSites(f, text);
    for (const s of sites) {
      const r = resolveSpec(f, s.text, universe);
      if (!r) continue;
      if (!r.file) {
        unresolved.push(`${f}: ${s.text}`);
        continue;
      }
      edges.push({ from: f, to: r.file, spec: s.text, typeOnly: s.typeOnly, kind: s.kind });
    }
  }
  return { edges, unresolved };
}

// ---------------------------------------------------------------- plan

function r6Name(f) {
  if (/\.node(\.test)?\.(ts|tsx)$/.test(f)) return f;
  return f.replace(/(\.test)?\.(ts|tsx)$/, (m, t, e) => `.node${t ?? ''}.${e}`);
}

function featureOf(f) {
  const m = /^src\/features\/([^/]+)\//.exec(f);
  return m ? m[1] : null;
}
/** A page under app/ (not app/api) belongs to the feature its route names: app/(timelines)/… → timelines. */
const FEATURES = new Set(['team', 'demand', 'roadmap', 'contract', 'data', 'plans', 'timelines']);
function appFeature(f) {
  if (!f.startsWith('app/') || f.startsWith('app/api/')) return null;
  const hits = new Set(
    f
      .split('/')
      .slice(1, -1)
      .map((s) => s.replace(/^\((.*)\)$/, '$1'))
      .filter((s) => FEATURES.has(s)),
  );
  return hits.size === 1 ? [...hits][0] : null;
}
const teamSub = (f) => (/^src\/features\/team\/(gap|roster)\//.exec(f) || [])[1] || null;

function plan({ quiet = false, allowDirty = false } = {}) {
  if (!allowDirty && git('status', '--porcelain').trim()) die('R0: the working tree is dirty');
  const all = trackedFiles();
  const universe = new Set(all);
  const src = all.filter((f) => f.startsWith('src/'));

  // R0
  for (const f of src) {
    const top = f.split('/')[1];
    if (!KNOWN_TOP.has(top)) die(`R0: unknown top-level src entry "${top}" (${f})`);
    if (top === 'views') {
      const v = f.split('/')[2];
      if (!(v in VIEW_PREFIX)) die(`R0: unknown view folder src/views/${v}`);
    }
  }
  const untracked = git('ls-files', '--others', '--exclude-standard', 'src').trim();
  if (untracked) die(`untracked files in source folders:\n${untracked}`);

  const dest = new Map(); // old -> { to, rule }
  const set = (from, to, rule) => dest.set(from, { to, rule });

  for (const f of src) {
    // R1
    let m;
    if ((m = /^src\/derive\/(projectNames(\.test)?\.ts)$/.exec(f))) {
      set(f, `src/domain/${m[1]}`, 'R1');
      continue;
    }
    if ((m = /^src\/components\/(announce(\.test)?\.ts)$/.exec(f))) {
      set(f, `src/lib/${m[1]}`, 'R1');
      continue;
    }
    if ((m = /^src\/views\/PlanningSettings\/(SettingsTabs(\.test)?\.tsx)$/.exec(f))) {
      set(f, `src/components/topnav/${m[1]}`, 'R1');
      continue;
    }
    if (f.startsWith('src/plans/')) {
      set(f, 'src/importers/' + f.slice('src/plans/'.length), 'R1');
      continue;
    }
    // R2
    if ((m = /^src\/views\/([^/]+)\/(.+)$/.exec(f))) {
      const parts = m[2].split('/');
      const file = parts.pop();
      set(f, ['src', VIEW_PREFIX[m[1]], ...parts.map(kebab), file].join('/'), 'R2');
      continue;
    }
    // R3
    if (f.startsWith('src/state/timelines/')) {
      set(f, 'src/features/timelines/state/' + f.slice(20), 'R3');
      continue;
    }
    if (f.startsWith('src/engine/timelines/')) {
      set(f, 'src/features/timelines/engine/' + f.slice(21), 'R3');
      continue;
    }
  }

  // Graph on the old tree, for R5 and for V2 later.
  const { edges: oldEdges, unresolved: oldUnresolved } = graphOf(all, universe);
  const where = (f) => dest.get(f)?.to ?? f;

  // R5 fixpoint: a kernel file moves into a feature when every non-test
  // importer of it sits in that one feature. A test follows its subject.
  const importers = new Map();
  for (const e of oldEdges) {
    if (!e.to.startsWith('src/')) continue;
    if (!importers.has(e.to)) importers.set(e.to, new Set());
    importers.get(e.to).add(e.from);
  }
  const r5 = new Map();
  for (let changed = true; changed; ) {
    changed = false;
    for (const f of src) {
      if (dest.has(f) || r5.has(f) || TEST_RE.test(f) || R4_STAY.some((r) => r.test(f))) continue;
      // Its own test follows it; every other importer, tests included, counts.
      const own = f.replace(/\.(ts|tsx)$/, '.test.$1');
      const imp = [...(importers.get(f) ?? [])].filter((i) => i !== own && i !== f);
      if (!imp.length) continue;
      const feats = new Set(imp.map((i) => featureOf(r5.get(i) ?? where(i)) ?? appFeature(i)));
      if (feats.size !== 1) continue;
      const [feat] = feats;
      if (!feat) continue;
      const layer = f.split('/')[1];
      const sub = layer === 'state' || layer === 'engine' ? `/${layer}` : '';
      r5.set(f, `src/features/${feat}${sub}/${posix.basename(f)}`);
      changed = true;
    }
  }
  for (const [f, to] of [...r5]) {
    const t = f.replace(/\.(ts|tsx)$/, '.test.$1');
    if (universe.has(t) && !r5.has(t)) r5.set(t, posix.join(posix.dirname(to), posix.basename(t)));
  }
  const got = Object.fromEntries([...r5].sort());
  const want = Object.fromEntries(Object.entries(R5_PINS).sort());
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    console.error('R5 drift. Got:', got, '\nPinned:', want);
    die('R5: the fixpoint differs from the 7 pinned moves');
  }
  for (const [f, to] of r5) set(f, to, 'R5');

  // R6: the .node infix, on the final location.
  const nodeImporters = new Set();
  for (const f of src) {
    if (!CODE_EXT.test(f)) continue;
    if (codeSites(f, read(f)).some((s) => NODE_BUILTIN.test(s.text))) nodeImporters.add(f);
  }
  for (const f of nodeImporters) {
    const cur = where(f);
    const named = r6Name(cur);
    if (named !== cur)
      dest.set(f, { to: named, rule: (dest.get(f)?.rule ? dest.get(f).rule + '+' : '') + 'R6' });
  }

  // Collision checks.
  const rows = [...dest]
    .map(([from, { to, rule }]) => ({ from, to, rule }))
    .sort((a, b) => a.from.localeCompare(b.from));
  const targets = new Map();
  const lowerTargets = new Map();
  for (const r of rows) {
    if (targets.has(r.to)) die(`duplicate target ${r.to}`);
    targets.set(r.to, r.from);
    const lt = r.to.toLowerCase();
    if (lowerTargets.has(lt)) die(`case-insensitive clash: ${r.to} vs ${lowerTargets.get(lt)}`);
    lowerTargets.set(lt, r.to);
    if (dest.has(r.to) && r.to !== r.from) die(`chain: ${r.from} -> ${r.to}, which itself moves`);
    if (universe.has(r.to) && !dest.has(r.to)) die(`target exists and does not move: ${r.to}`);
  }
  const finalFiles = new Set(all.map(where));
  for (const f of finalFiles) {
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join('/');
      if (finalFiles.has(dir)) die(`file/directory clash at ${dir}`);
    }
  }

  // Placement checks on the mapped graph.
  const violations = [];
  for (const e of oldEdges) {
    if (e.kind === 'url') continue; // a file read (new URL), not an import: lint zones do not see it
    const a = where(e.from),
      b = where(e.to);
    if (!a.startsWith('src/') || !b.startsWith('src/')) continue;
    const fa = featureOf(a),
      fb = featureOf(b);
    if (fb && !fa) violations.push(`kernel→feature: ${a} → ${b}`);
    else if (fa && fb && fa !== fb) violations.push(`cross-feature: ${a} → ${b}`);
    else if (fa === 'team' && teamSub(a) && teamSub(b) && teamSub(a) !== teamSub(b))
      violations.push(`gap↔roster: ${a} → ${b}`);
  }
  if (violations.length) die(`placement checks failed:\n  ${violations.join('\n  ')}`);

  const map = {
    base: git('rev-parse', 'HEAD').trim(),
    rows,
    oldEdges: oldEdges.map((e) => [e.from, e.to, e.kind]),
    oldUnresolved,
    globalsSheets: cssSites('app/globals.css', read('app/globals.css'))
      .filter((s) => s.kind === 'css-import')
      .map((s) => resolveSpec('app/globals.css', s.text, universe)?.file ?? s.text),
  };
  const body = JSON.stringify({ base: map.base, rows: map.rows }, null, 2);
  map.sha = sha256(body);
  fs.writeFileSync(RUN_MAP, JSON.stringify(map, null, 2) + '\n');

  if (!quiet) {
    const byRule = {};
    for (const r of rows) byRule[r.rule] = (byRule[r.rule] ?? 0) + 1;
    console.log(`plan: ${rows.length} moves`, byRule);
    console.log(
      `plan: R6 (.node) files: ${rows
        .filter((r) => r.rule.includes('R6'))
        .map((r) => r.to)
        .join(', ')}`,
    );
    console.log(
      `plan: ${oldEdges.length} edges, ${oldUnresolved.length} unresolved on the old tree`,
    );
    if (oldUnresolved.length) console.log('  ' + oldUnresolved.join('\n  '));
    console.log(
      `plan: placement checks pass (0 cross-feature, 0 kernel→feature, gap↔roster clean)`,
    );
    console.log(`plan: map ${RUN_MAP}`);
    console.log(`plan: map SHA ${map.sha}`);
  }
  return map;
}

function loadMap(file = RUN_MAP) {
  if (!fs.existsSync(file)) die(`no map at ${file}; run plan first`);
  return JSON.parse(read(file));
}

// ---------------------------------------------------------------- move

function move({ commit = true, rows: given } = {}) {
  const map = given ? { rows: given } : loadMap();
  if (!given && git('status', '--porcelain').trim()) die('the working tree is dirty');
  for (const { from, to } of map.rows) {
    if (!fs.existsSync(from)) {
      if (given) continue;
      die(`missing source ${from}`);
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    git('mv', from, to);
  }
  if (!commit) return;
  git(
    'commit',
    '-q',
    '-m',
    'refactor: move src/views into src/features (pure git mv, bisect skip)\n\n' +
      'Commit 1 of 3 of the feature-folder restructure (plan Appendix E, E-F).\n' +
      'Renames only, 100% similarity. Imports still point at the old paths, so\n' +
      'this commit does not build: `git bisect skip` it.\n\n' +
      `Map SHA ${map.sha}`,
  );
  const rows = git('diff', '--name-status', '-M', '-l999999', 'HEAD~1', 'HEAD').trim().split('\n');
  const bad = rows.filter((r) => !r.startsWith('R100'));
  if (bad.length) die(`commit 1 has non-R100 rows:\n${bad.join('\n')}`);
  if (rows.length !== map.rows.length)
    die(`commit 1 has ${rows.length} rows, the map has ${map.rows.length}`);
  console.log(
    `move: ${rows.length} R100 renames committed (${git('rev-parse', '--short', 'HEAD').trim()})`,
  );
}

// ---------------------------------------------------------------- rewrite

/** Mention table: old path text -> new path text, longest first. */
function mentionTable(rows) {
  const pairs = new Map();
  const add = (a, b) => {
    if (a !== b && !pairs.has(a)) pairs.set(a, b);
  };
  for (const { from, to } of rows) {
    add(from, to);
    add(stripExt(from), stripExt(to));
    const a = from.replace(/^src\//, ''),
      b = to.replace(/^src\//, '');
    add(a, b);
    add(stripExt(a), stripExt(b));
    add('@/' + stripExt(a), '@/' + stripExt(b));
  }
  // Directories that map as a whole (every file under them keeps its relative path).
  const dirs = new Map();
  for (const { from, to } of rows) {
    const fp = from.split('/'),
      tp = to.split('/');
    if (posix.basename(from) !== posix.basename(to)) continue; // R6 renames: file keys only
    for (let i = fp.length - 1, j = tp.length - 1; i >= 2 && j >= 1; i--, j--) {
      const od = fp.slice(0, i).join('/'),
        nd = tp.slice(0, j).join('/');
      if (!dirs.has(od)) dirs.set(od, new Set());
      dirs.get(od).add(nd);
    }
  }
  const allTracked = trackedFilesAtMapBase(rows);
  const moving = new Set(rows.map((r) => r.from));
  for (const [od, set] of dirs) {
    if (set.size !== 1) continue;
    const [nd] = set;
    // Only when nothing under od stays behind.
    if (allTracked.some((f) => f.startsWith(od + '/') && !moving.has(f))) continue;
    add(od, nd);
    // Without the src/ prefix only when it still has a slash: a bare "plans"
    // would rewrite the English word.
    const bare = od.replace(/^src\//, '');
    if (bare.includes('/')) add(bare, nd.replace(/^src\//, ''));
    add('@/' + bare, '@/' + nd.replace(/^src\//, ''));
  }
  return [...pairs].sort((x, y) => y[0].length - x[0].length);
}

let _baseFiles;
function trackedFilesAtMapBase(rows) {
  if (_baseFiles) return _baseFiles;
  const now = trackedFiles();
  const back = new Map(rows.map((r) => [r.to, r.from]));
  _baseFiles = now.map((f) => back.get(f) ?? f);
  return _baseFiles;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function mentionRegex(table) {
  // Before: not a path character. After: not a path character, and not a
  // ".ext" that would make it a different file.
  const alt = table.map(([a]) => escapeRe(a)).join('|');
  return new RegExp(`(?<![A-Za-z0-9_./\\-])(${alt})(?![A-Za-z0-9_\\-]|\\.[A-Za-z0-9])`, 'g');
}

function rewriteMentions(text, table, re) {
  const lookup = new Map(table);
  return text.replace(re, (m) => lookup.get(m) ?? m);
}

async function rewrite({ rows: given, quiet = false } = {}) {
  const map = given ? { rows: given } : loadMap();
  const rows = map.rows;
  const now = trackedFiles();
  const back = new Map(rows.map((r) => [r.to, r.from]));
  const fwd = new Map(rows.map((r) => [r.from, r.to]));
  const oldUniverse = new Set(now.map((f) => back.get(f) ?? f));
  const table = mentionTable(rows);
  const re = mentionRegex(table);
  const changed = [];
  let sitesRewritten = 0;

  for (const f of now) {
    if (isNeverEdit(f) || !TEXT_EXT.test(f)) continue;
    const orig = read(f);
    let text = orig;
    const oldSelf = back.get(f) ?? f;

    // 1. Module specifiers, resolved on the OLD tree and re-emitted for the new one.
    const edits = [];
    if (CODE_EXT.test(f)) {
      for (const s of codeSites(f, text)) {
        const r = resolveSpec(oldSelf, s.text, oldUniverse);
        if (!r?.file) continue;
        const newTarget = fwd.get(r.file) ?? r.file;
        if (newTarget === r.file && f === oldSelf) continue;
        const out = emitSpec(f, newTarget, s.text, r.form);
        if (out !== s.text) edits.push({ start: s.start, end: s.end, out });
      }
      edits.sort((a, b) => b.start - a.start);
      for (const e of edits) text = text.slice(0, e.start) + e.out + text.slice(e.end);
    } else if (f.endsWith('.css')) {
      for (const s of cssSites(f, text)) {
        const r = resolveSpec(oldSelf, s.text, oldUniverse);
        if (!r?.file) continue;
        const newTarget = fwd.get(r.file) ?? r.file;
        if (newTarget === r.file && f === oldSelf) continue;
        const out = emitSpec(f, newTarget, s.text, r.form);
        if (out === s.text) continue;
        const q = new RegExp(`(['"(])${escapeRe(s.text)}(['")])`, 'g');
        text = text.replace(q, (_, a, b) => `${a}${out}${b}`);
        edits.push(1);
      }
    }
    sitesRewritten += edits.length;

    // 2. Path mentions: strings, comments, JSX text, JSONC, docs.
    text = rewriteMentions(text, table, re);

    if (text !== orig) {
      fs.writeFileSync(f, text);
      changed.push(f);
    }
  }

  // 3. Prettier, keeping each file's line endings.
  let formatted = 0;
  for (const f of changed) {
    const info = await prettier.getFileInfo(f, { ignorePath: '.prettierignore' });
    if (info.ignored || !info.inferredParser) continue;
    const options = { ...(await prettier.resolveConfig(f)), filepath: f, endOfLine: 'auto' };
    const src = read(f);
    const out = await prettier.format(src, options);
    if (out !== src) {
      fs.writeFileSync(f, out);
      formatted++;
    }
  }
  if (!quiet)
    console.log(
      `rewrite: ${sitesRewritten} specifier sites, ${changed.length} files changed, ${formatted} reflowed by prettier`,
    );
  return changed;
}

// ---------------------------------------------------------------- verify

function verify({ commit1 } = {}) {
  const map = loadMap(fs.existsSync(RUN_MAP) ? RUN_MAP : COMMITTED_MAP);
  const now = trackedFiles();
  const universe = new Set(now);
  const fwd = new Map(map.rows.map((r) => [r.from, r.to]));
  const results = [];
  const ok = (id, pass, detail) => {
    results.push({ id, pass, detail });
  };

  const { edges, unresolved } = graphOf(now, universe);
  // V1: unresolved sites (minus those that were already unresolved before).
  const before = new Set(
    (map.oldUnresolved ?? []).map((u) => {
      const [f, ...rest] = u.split(': ');
      return `${fwd.get(f) ?? f}: ${rest.join(': ')}`;
    }),
  );
  const fresh = unresolved.filter((u) => !before.has(u));
  ok(
    'V1',
    fresh.length === 0,
    `${fresh.length} unresolved site(s)${fresh.length ? ':\n    ' + fresh.slice(0, 30).join('\n    ') : ''}`,
  );

  // V2: the edge multiset, mapped, is preserved.
  const key = (a, b, k) => `${a} -> ${b} [${k}]`;
  const count = (list) => list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map());
  const oldK = count(
    (map.oldEdges ?? []).map(([a, b, k]) => key(fwd.get(a) ?? a, fwd.get(b) ?? b, k)),
  );
  const newK = count(edges.map((e) => key(e.from, e.to, e.kind)));
  const added = [],
    removed = [];
  for (const [k, n] of newK) if ((oldK.get(k) ?? 0) < n) added.push(k);
  for (const [k, n] of oldK) if ((newK.get(k) ?? 0) < n) removed.push(k);
  const nOld = [...oldK.values()].reduce((a, b) => a + b, 0),
    nNew = edges.length;
  ok(
    'V2',
    added.length === 0 && removed.length === 0,
    `${nOld} old, ${nNew} new, ${added.length} added, ${removed.length} removed` +
      (added.length + removed.length
        ? '\n    + ' +
          added.slice(0, 15).join('\n    + ') +
          '\n    - ' +
          removed.slice(0, 15).join('\n    - ')
        : ''),
  );

  // V3: the ordered globals.css sheet list maps 1:1.
  const sheets = cssSites('app/globals.css', read('app/globals.css'))
    .filter((s) => s.kind === 'css-import')
    .map((s) => resolveSpec('app/globals.css', s.text, universe)?.file ?? s.text);
  const want = (map.globalsSheets ?? []).map((f) => fwd.get(f) ?? f);
  ok(
    'V3',
    JSON.stringify(sheets) === JSON.stringify(want),
    `${sheets.length} sheets, order ${JSON.stringify(sheets) === JSON.stringify(want) ? 'kept' : 'CHANGED'}`,
  );

  // V4: zero old-path mentions outside the exclusions.
  const oldPath =
    /(?<![A-Za-z0-9_./-])(@\/|src\/)?(views\/(Team|Cockpit|Capacity|Demand|Roadmap|Contract|Data|Plans|PlansSettings|Timelines|PlanningSettings)\b|src\/plans\b|@\/plans\/|(src\/)?(state|engine)\/timelines\b)/;
  const hits = [];
  for (const f of now) {
    if (isNeverEdit(f) || !TEXT_EXT.test(f)) continue;
    read(f)
      .split('\n')
      .forEach((line, i) => {
        if (oldPath.test(line)) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
  }
  ok(
    'V4',
    hits.length === 0,
    `${hits.length} old-path mention(s)${hits.length ? ':\n    ' + hits.slice(0, 30).join('\n    ') : ''}`,
  );

  // V5: src/views and src/plans are gone.
  const left = now.filter((f) => f.startsWith('src/views/') || f.startsWith('src/plans/'));
  ok('V5', left.length === 0, `${left.length} file(s) left under src/views or src/plans`);

  // V6: commit 1 has only R100 rows.
  const c1 = commit1 ?? git('log', '--format=%H', '--grep=pure git mv, bisect skip', '-n1').trim();
  if (c1) {
    const rows = git('diff', '--name-status', '-M', '-l999999', `${c1}~1`, c1).trim().split('\n');
    const bad = rows.filter((r) => !r.startsWith('R100'));
    ok('V6', bad.length === 0, `${rows.length} rows in ${c1.slice(0, 7)}, ${bad.length} not R100`);
  } else ok('V6', false, 'commit 1 not found');

  // V7: the bare-node closure is relative with an extension.
  const seeds = [
    'src/domain/generated.ts',
    'src/domain/monitor.ts',
    'src/domain/pages.ts',
    'src/domain/personEmail.ts',
    'src/domain/sowFields.ts',
    'src/domain/timelines.ts',
    'src/domain/projectNames.ts',
    'src/importers/privacy.ts',
    'src/state/pageOwnership.ts',
    'src/state/slices/shared.ts',
  ].filter((f) => universe.has(f));
  for (const e of edges)
    if (e.from.startsWith('db/') && !TEST_RE.test(e.from) && !e.typeOnly && e.to.startsWith('src/'))
      seeds.push(e.to);
  const closure = new Set();
  const stack = [...seeds];
  const bad7 = [];
  while (stack.length) {
    const f = stack.pop();
    if (closure.has(f)) continue;
    closure.add(f);
    for (const e of edges) {
      if (e.from !== f || e.typeOnly || e.kind === 'typeof-import') continue;
      if (
        !(e.spec.startsWith('./') || e.spec.startsWith('../')) ||
        !/\.(ts|tsx|mts|js|mjs|json)$/.test(e.spec.split('?')[0])
      )
        bad7.push(`${f}: '${e.spec}'`);
      stack.push(e.to);
    }
  }
  ok(
    'V7',
    bad7.length === 0,
    `${closure.size} module(s) in the closure, ${bad7.length} bad specifier(s)${bad7.length ? ':\n    ' + bad7.join('\n    ') : ''}`,
  );

  // V8: every src file importing a Node built-in is named *.node.*.
  const bad8 = now
    .filter(
      (f) => f.startsWith('src/') && CODE_EXT.test(f) && !/\.node(\.test)?\.(ts|tsx)$/.test(f),
    )
    .filter((f) => codeSites(f, read(f)).some((s) => NODE_BUILTIN.test(s.text)));
  ok(
    'V8',
    bad8.length === 0,
    `${bad8.length} file(s) import a Node built-in without the .node infix${bad8.length ? ': ' + bad8.join(', ') : ''}`,
  );

  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} ${r.id}  ${r.detail}`);
  if (results.some((r) => !r.pass)) process.exit(1);
}

// ---------------------------------------------------------------- fix-branch

// For a branch cut before the move. Run it ON that branch, with a clean tree:
// it replays the committed map (moves what exists, maps new files in old view
// folders by R2), rewrites references and commits. Then merge main into the
// branch; git pairs the renames on both sides.
async function fixBranch() {
  if (git('status', '--porcelain').trim()) die('the working tree is dirty');
  const map = loadMap(COMMITTED_MAP);
  const rows = map.rows.filter((r) => fs.existsSync(r.from));
  const known = new Set(map.rows.map((r) => r.from));
  for (const f of trackedFiles()) {
    if (known.has(f)) continue;
    const m = /^src\/views\/([^/]+)\/(.+)$/.exec(f);
    if (!m || !(m[1] in VIEW_PREFIX)) continue;
    const parts = m[2].split('/');
    const file = parts.pop();
    rows.push({
      from: f,
      to: ['src', VIEW_PREFIX[m[1]], ...parts.map(kebab), file].join('/'),
      rule: 'R2',
    });
  }
  move({ commit: false, rows });
  await rewrite({ rows });
  git('add', '-A');
  git(
    'commit',
    '-q',
    '-m',
    'refactor: replay the feature-folder restructure on this branch\n\nscripts/restructure-features.mjs fix-branch',
  );
  console.log(
    `fix-branch: ${rows.length} moves replayed and committed. Now merge main into this branch.`,
  );
}

// ---------------------------------------------------------------- main

const cmd = process.argv[2];
const flags = new Set(process.argv.slice(3));
switch (cmd) {
  case 'plan':
    plan({ allowDirty: flags.has('--allow-dirty') });
    break;
  case 'move':
    move();
    break;
  case 'rewrite':
    await rewrite();
    break;
  case 'verify':
    verify({ commit1: process.argv.find((a) => a.startsWith('--commit1='))?.slice(10) });
    break;
  case 'fix-branch':
    await fixBranch();
    break;
  default:
    console.log('usage: node scripts/restructure-features.mjs plan|move|rewrite|verify|fix-branch');
    process.exit(cmd ? 1 : 0);
}
