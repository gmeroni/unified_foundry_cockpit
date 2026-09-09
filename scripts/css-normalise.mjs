#!/usr/bin/env node
// Serialise a stylesheet through Lightning CSS, so two sheets compiled by
// DIFFERENT compilers can be compared for content instead of for dialect.
//
//   node scripts/css-normalise.mjs <in.css> <out.css>
//   node scripts/css-normalise.mjs --built <out.css>     the last build's sheet
//
// WHY. css-parity.mjs compares declaration text. Vite compiled this project's
// CSS with postcss + esbuild and Next compiles it with Lightning CSS, and
// Lightning re-serialises declarations in its own canonical order, prefixes to
// its own browser targets, and writes `@media (width <= 860px)` where postcss
// wrote `max-width`. Hand the harness one sheet from each era and it reports
// hundreds of differences for a stylesheet whose source did not change by a
// byte. Run both through this first and the residue is the real difference.
//
// AND READ THE OTHER HALF, in css-parity.mjs's header: doing this to both sides
// also hides whatever the normaliser does to both, which is how an unprefixed
// `backdrop-filter` nearly went missing unnoticed. Property SETS come from the
// unnormalised run; ORDER comes from this one.
//
// `lightningcss` is deliberately NOT a dependency. It is needed for the span of
// one comparison, by a person who has decided to make one:
//
//   npm i --no-save lightningcss
//
// FONT URLS are folded to a stable name. Every bundler content-hashes them, and
// a rule whose only difference is the hash in a `src:` is the same rule.

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILT_CSS_DIRS = [
  path.join(ROOT, '.next', 'static', 'chunks'),
  path.join(ROOT, 'dist', 'assets'),
];

function builtStylesheet() {
  for (const dir of BUILT_CSS_DIRS) {
    let files;
    try {
      files = readdirSync(dir).filter((f) => f.endsWith('.css'));
    } catch {
      continue;
    }
    if (files.length === 0) continue;
    if (files.length !== 1) {
      console.error(
        `expected exactly one stylesheet in ${path.relative(ROOT, dir)}, found ${files.length}`,
      );
      process.exit(1);
    }
    return path.join(dir, files[0]);
  }
  console.error(
    'no built stylesheet in ' +
      BUILT_CSS_DIRS.map((d) => path.relative(ROOT, d)).join(' or ') +
      ' -- run `npm run build` first',
  );
  process.exit(1);
}

const args = process.argv.slice(2);
const useBuilt = args[0] === '--built';
const source = useBuilt ? builtStylesheet() : args[0] && path.resolve(ROOT, args[0]);
const dest = args[1] && path.resolve(ROOT, args[1]);

if (!source || !dest) {
  console.error('usage: node scripts/css-normalise.mjs <in.css|--built> <out.css>');
  process.exit(1);
}

let lightningcss;
try {
  lightningcss = await import('lightningcss');
} catch {
  console.error(
    'lightningcss is not installed. It is not a dependency:\n\n  npm i --no-save lightningcss\n',
  );
  process.exit(1);
}

const text = readFileSync(source, 'utf8').replace(
  /url\(["']?[^)"']*?([a-z0-9-]+-wght-normal)[^)"']*\.woff2["']?\)/g,
  'url("$1.woff2")',
);

const { code } = lightningcss.transform({
  filename: source,
  code: Buffer.from(text),
  minify: true,
});

writeFileSync(dest, code);
console.log(
  `${path.relative(ROOT, source)} -> ${path.relative(ROOT, dest)} (${code.length} bytes)`,
);
