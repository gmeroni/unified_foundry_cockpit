// The two faces the app renders in, loaded by Next rather than by a stylesheet.
//
// WHAT THIS REPLACES. app/globals.css used to open with two lines:
//
//   @import '@fontsource-variable/geist/wght.css';
//   @import '@fontsource-variable/geist-mono/wght.css';
//
// Those sheets declare `@font-face` for every subset Geist ships -- latin,
// latin-ext, cyrillic, cyrillic-ext, vietnamese, each in normal and italic,
// twenty files -- and the browser cannot start fetching any of them until it
// has parsed the stylesheet that mentions them. There is no `<link rel=
// preload>` and no `size-adjust` fallback, so first paint is Segoe UI at Segoe
// UI's metrics and the swap to Geist reflows every line of it. `next/font`
// fixes exactly those two things and is the reason this is a module and not two
// more `@import` lines pointing at @fontsource/ibm-plex-*.
//
// NO CDN, which is rule-level here: a Google Fonts `<link>` hangs the headless
// screenshot harness, and that harness is what gives this repo visual
// regression tests at all. `next/font/local` reads files off disk at build
// time and emits them as same-origin static assets, so it does not have a
// network leg to hang on. (`next/font/google` would also be safe -- it
// downloads at build time, not in the browser -- but the files are already
// vendored in node_modules, so there is nothing to download.)
//
// WHY THE PATHS POINT INTO node_modules. @fontsource ships the woff2 files
// themselves; copying seven of them into app/ would be a second copy that no
// `npm update` can reach. The three `@fontsource/ibm-plex-*` packages are
// `dependencies` rather than `devDependencies` for this reason and only this
// one: the production build resolves these paths, so a devDependency-only
// install breaks `next build`.
//
// PLEX IS NOT A VARIABLE FONT ON @fontsource -- it ships static cuts, so every
// weight the app asks for has to be a file listed below or the browser
// SYNTHESISES it by smearing the nearest one. That is why this list is derived
// from a grep of the stylesheets rather than chosen: sans uses 300 (display),
// 400, 500, 600 and 700; mono uses 400 and 700. Adding a `font-weight` the app
// did not have before means adding a cut here, and `src/styles/app.css` carries
// the note about the one weight that had no cut at all (`h1 { font-weight: 650
// }`, a variable-font trick).
//
// NINE FILES, 174 KB, against the two Geist latin files a latin page actually
// fetched, at 57.9 KB. Three times the bytes, and measured rather than
// estimated -- `.next/static/media` after a build, and `link[rel=preload]` in
// the document says all nine are fetched up front rather than on demand.
//
// PER-CUT PRELOAD IS NOT AVAILABLE, and the 2026-12 audit asked for it (preload
// only sans 400 + 600 and mono 400). `next/font/local` takes `preload` on the
// loader call and preloads every file in `src`, so the choice is all of a family
// or none of it. Splitting the rare weights into a second loader would give them
// a second font-family name, and a browser does not fall through to another
// family to find a missing weight -- every stylesheet that asks for 300, 500 or
// 700 would have to name the second family, and those sheets are not this
// file's. Left as is until that is done on purpose.
//
// That is the trade and it is not free. What the 174 KB buys that the 58 KB
// did not: the fetch starts from the document instead of after the stylesheet
// parses, and the pre-swap paint is laid out on Plex's metrics instead of
// Segoe UI's. The lever if it ever needs pulling is `preload: false` on the
// mono family -- 58.8 KB of the 174 -- but mono sets every figure in the first
// viewport of every route, so deferring it would put back exactly the flash
// this file exists to remove.

// EVERY PATH BELOW IS WRITTEN OUT IN FULL, which is not a style choice. The
// first draft factored the two directory prefixes into consts and interpolated
// them, and `next build` refused the file ten times over with "Font loader
// values must be explicitly written literals". The loader reads this call out
// of the AST before any JavaScript runs, so there is nothing to interpolate
// with -- a template literal with a `${}` in it is not a value it can see.
// Worth knowing before trying to tidy this up again; `npm run typecheck` and
// `npm run lint` are both perfectly happy with the version that cannot build.

import localFont from 'next/font/local';

/**
 * IBM Plex Sans. Stands in for Söhne, which is proprietary -- see DESIGN.md's
 * Type section. Weight 300 is the display cut the whole direction rests on.
 *
 * `adjustFontFallback: 'Arial'` is the default and is stated anyway, because it
 * is the half of this that the @import never did: Next measures Plex's ascent,
 * descent, line gap and average character width and emits a synthetic
 * `@font-face` over local Arial with `size-adjust`/`ascent-override` set to
 * match, so the pre-swap paint occupies the same boxes as the post-swap one.
 */
export const plexSans = localFont({
  src: [
    {
      path: '../node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-300-normal.woff2',
      weight: '300',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2',
      weight: '600',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-700-normal.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  variable: '--font-plex-sans',
  display: 'swap',
  adjustFontFallback: 'Arial',
  fallback: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
});

/**
 * IBM Plex Mono. Four cuts. The mono family only ever sets figures: 400 on the
 * grid cells themselves (`cells.css`, `DataGrid.css`, `data.css`), 700 on the
 * totals row under them, and 600 on the two PNG exporters' amount columns --
 * which a DOM audit cannot see, because they are `ctx.font` strings drawn onto
 * a canvas rather than elements.
 *
 * 500 IS HERE BECAUSE A MEASUREMENT PUT IT HERE, not a grep. The first version
 * of this list had three cuts and a walk of the rendered cockpit found 33
 * elements asking for mono 500 -- `.heat-cell--neutral .heat-cell__figure` and
 * its siblings in HeatCell.css, which carry a deliberate 700/600/500 weight
 * ramp so that intensity is legible without colour (DESIGN.md's sixth rule).
 * Dropping the lightest step onto a synthesised 400 would have smeared exactly
 * the channel that ramp exists to provide, on the one surface the whole
 * typeface was chosen for.
 */
export const plexMono = localFont({
  src: [
    {
      path: '../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2',
      weight: '600',
      style: 'normal',
    },
    {
      path: '../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  variable: '--font-plex-mono',
  display: 'swap',
  adjustFontFallback: 'Arial',
  fallback: ['SFMono-Regular', 'ui-monospace', 'Consolas', 'monospace'],
});

/**
 * The class that defines `--font-plex-sans` and `--font-plex-mono`. Belongs on
 * `<html>` -- `src/styles/tokens.css` reads both from `:root`, which IS that
 * element, so putting it on `<body>` would leave the tokens unresolved.
 *
 * EVERY `<html>` IN THIS REPO NEEDS IT, and there are two: app/layout.tsx and
 * app/global-error.tsx, which replaces that layout rather than nesting inside
 * it. tokens.css gives both `var()` calls a literal fallback so a missed one
 * degrades to the system stack instead of to an unstyled page, but degrading is
 * not the plan.
 */
export const fontVariables = `${plexSans.variable} ${plexMono.variable}`;
