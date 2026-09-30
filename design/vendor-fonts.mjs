/*
 * vendor-fonts.mjs — copy the Plex woff2 the mockups need into design/mockups/fonts/.
 *
 * The mockups are served by a plain static server rooted at design/mockups, so they
 * cannot reach node_modules; and a CDN is banned. This is the same move
 * scripts/docs-mirror.mjs already makes for Next's docs, for the same reason.
 */
import { cp, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';

const OUT = path.join('design', 'mockups', 'fonts');
await mkdir(OUT, { recursive: true });

// latin subset only; the mockups are English.
const WANT = [
  ['@fontsource/ibm-plex-sans', ['300', '400', '600']],
  ['@fontsource/ibm-plex-sans-condensed', ['600']],
  ['@fontsource/ibm-plex-mono', ['300', '400', '500', '600']],
];

let n = 0;
for (const [pkg, weights] of WANT) {
  const dir = path.join('node_modules', pkg, 'files');
  const files = await readdir(dir);
  for (const w of weights) {
    const hit = files.find((f) => f.includes(`latin-${w}-normal`) && f.endsWith('.woff2'));
    if (!hit) {
      console.log(`MISSING ${pkg} ${w}`);
      continue;
    }
    await cp(path.join(dir, hit), path.join(OUT, hit));
    console.log(hit);
    n++;
  }
}
console.log(`\n${n} file(s) vendored.`);
