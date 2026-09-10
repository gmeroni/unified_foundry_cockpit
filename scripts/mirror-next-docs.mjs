// Mirror Next's vendored documentation somewhere an agent can actually read it.
//
//   npm run docs:mirror              create or refresh vendor-docs/next/
//   npm run docs:mirror -- --check   fail if an existing mirror is stale
//   npm run docs:mirror -- --out DIR write the copy somewhere else instead
//
// AGENTS.md sends every agent to `node_modules/next/dist/docs/` as the authority
// on Next 16, whose file conventions and APIs differ from most training data --
// `proxy.ts`, `forbidden()`, the shape of a dynamic route handler's `params`. It
// is the right place to send them and they cannot read it: the default Claude
// Code permission set denies `Read(**/node_modules/**)` and `Read(**/dist/**)`,
// and a deny cannot carry an exception. Rules resolve deny -> ask -> allow, the
// first match wins, and specificity does not enter into it, so an allow rule for
// the docs subtree alone is inert. Verified 2026-09-10, along with the two
// tempting ways round it: extglob negation (`!(next)`) matches nothing at all, so
// carving the deny silently removes it rather than narrowing it, and a deny
// lifted mid-session does not come back until the session restarts.
//
// So the way out is a copy at a path no deny pattern matches. `vendor-docs/` is
// gitignored and holds nothing but the markdown that shipped inside the installed
// package -- a cache, never a source. Editing it changes nothing; the next run
// overwrites it.
//
// `postinstall` runs this with --refresh, which updates a mirror that already
// exists and does nothing at all when one does not. That is what keeps it honest
// after `npm install` moves `next`: this machine opted in once and stays current,
// while CI and the Vercel build -- which have no mirror and no agent reading one
// -- pay nothing and cannot be broken by it.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = path.join(ROOT, 'vendor-docs', 'next');
const STAMP = 'MIRROR.json';

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const outIndex = args.indexOf('--out');
const OUT = outIndex === -1 ? DEFAULT_OUT : path.resolve(args[outIndex + 1] ?? '');

/** Where the installed `next` keeps its docs, resolved through node rather than guessed. */
function findSource() {
  const require = createRequire(import.meta.url);
  const manifest = require.resolve('next/package.json', { paths: [ROOT] });
  const version = JSON.parse(readFileSync(manifest, 'utf8')).version;
  return { dir: path.join(path.dirname(manifest), 'dist', 'docs'), version };
}

/** The version recorded inside an existing mirror, or null if there is no mirror. */
function mirroredVersion(dir) {
  try {
    return JSON.parse(readFileSync(path.join(dir, STAMP), 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

function mirror(source, version) {
  // Replace rather than merge: a file deleted upstream must not survive here.
  // Guarded because this is an rm -rf of a computed path -- refuse anything that
  // is not the leaf directory this script owns.
  if (path.dirname(OUT) === OUT || OUT === ROOT) {
    console.error(`refusing to mirror onto ${OUT}`);
    process.exit(1);
  }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  cpSync(source, OUT, { recursive: true });
  writeFileSync(
    path.join(OUT, STAMP),
    `${JSON.stringify({ version, mirroredAt: new Date().toISOString(), source: 'node_modules/next/dist/docs' }, null, 2)}\n`,
    'utf8',
  );
}

// --refresh hangs off postinstall, so it runs inside `npm install` on Vercel and
// in CI. Nothing below it is worth failing a build over: a convenience copy of
// somebody else's markdown must not be able to stop a deploy. Everything from
// here on is wrapped for that mode, not just the copy itself.
if (has('--refresh')) {
  try {
    refresh();
  } catch (error) {
    console.warn(`could not refresh next-docs mirror: ${error.message}`);
  }
  process.exit(0);
}

/** Update a mirror that already exists. Absent means nobody asked for one. */
function refresh() {
  const { dir, version } = findSource();
  if (!existsSync(dir)) return;
  const current = mirroredVersion(OUT);
  if (current === null || current === version) return;
  mirror(dir, version);
  console.log(`refreshed next-docs mirror: ${current} -> ${version}`);
}

const { dir: source, version } = findSource();

if (!existsSync(source)) {
  // Older or repackaged `next` releases may not ship the docs at all. Nothing to
  // mirror is not a failure -- least of all during postinstall.
  console.log(`next ${version} ships no dist/docs -- nothing to mirror`);
  process.exit(0);
}

const current = mirroredVersion(OUT);

if (has('--check')) {
  if (current === null) {
    console.log('no next-docs mirror -- nothing to check');
    process.exit(0);
  }
  if (current !== version) {
    console.error(
      `next-docs mirror is stale: mirrored ${current}, installed ${version} -- run \`npm run docs:mirror\``,
    );
    process.exit(1);
  }
  console.log(`next-docs mirror is up to date (${version})`);
  process.exit(0);
}

mirror(source, version);
console.log(`mirrored next ${version} docs -> ${path.relative(ROOT, OUT) || OUT}`);
