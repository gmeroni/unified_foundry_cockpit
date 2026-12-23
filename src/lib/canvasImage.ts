// The parts of a deck-ready PNG export that are not about what is being drawn.
//
// Lifted verbatim out of src/features/demand/projectsSummaryImage.ts when
// src/features/roadmap/roadmapImage.ts became the second exporter. Copying
// `roundRect` and an ellipsising `measureText` loop a second time is exactly the
// drift src/derive/ and styles/recipes.css exist to prevent, and the second time
// is when you extract rather than the third.
//
// WHY THESE FOUR AND NOT THE DRAWING. What each exporter draws is entirely its
// own — one is a table with fixed column x-positions, the other a gantt with a
// month axis. What they share is the setup that is easy to get subtly wrong and
// is already right: waiting for the webfont, the 2x backing store, and the
// baseline the rest of the arithmetic assumes.
//
// THE PALETTE IS DELIBERATELY NOT HERE. Both exporters hardcode LIGHT-theme
// literals, because an export is a deck slide and a deck slide is light whatever
// theme its author happens to be using. Anything a canvas draws has to be a
// string, and `getComputedStyle` on the tokens would make a dark-theme user
// export a dark PNG.
//
// THERE USED TO BE AN EXCEPTION, AND IT WAS THE BUG THE RULE PREDICTS.
// `fundModColorLiteral` in src/domain/funding.ts resolved `--c-fund-*` from the
// live stylesheet, justified as tracking a token edit. It tracked the theme as
// well, so a dark-theme export put the dark palette's pastel funding bars on a
// hardcoded white card. It returns the light literals now, and
// scripts/tokens.test.mjs keeps them honest — which is how a value stays in
// step with a token without reading the document it is not part of.

/** A rounded rectangle path. Radius is clamped so it cannot invert a small box. */
export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * Ellipsise `text` to fit `maxWidth`. `ctx.font` must already be set.
 *
 * MEASURES PIXELS, and that is the whole difference between this and
 * `previewOf` in src/features/demand/ProjectCard.tsx, which clamps CHARACTERS to
 * 180 for a native tooltip. The two look like the same helper and are not
 * interchangeable: a character budget cannot be met by a function that needs a
 * canvas context and a font, and a pixel budget cannot be met by counting
 * characters in a proportional face. A review on the PR that added `previewOf`
 * asked exactly whether one could be reused for the other and concluded no —
 * recorded here because moving this out of the exporter and into src/lib/ is
 * what makes the resemblance visible enough to act on.
 */
export function clipText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

export function downloadCanvas(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, 'image/png');
}

/**
 * The two families the app renders in, as canvas font strings.
 *
 * READ OFF THE DOCUMENT, WHICH IS NOT THE EXCEPTION THE HEADER WARNS ABOUT.
 * These used to be the literals `'Geist Variable', …` and `'Geist Mono
 * Variable', …`, and that stopped being possible with the Plex swap: the app
 * no longer loads a face under a name anybody can type. `next/font/local`
 * HASHES the family -- `__plexSans_1a2b3c` and a `__plexSans_Fallback_1a2b3c`
 * beside it -- so a literal here would name a family the document has never
 * heard of and every exported PNG would quietly come out in Segoe UI. A
 * string that cannot be written is a string that has to be read.
 *
 * The rule in this file's header is about the PALETTE, and it holds: a token
 * read is dangerous there because `--c-text` MEANS something different in dark
 * theme, so reading it exports a dark slide. `--font-sans` has one value in
 * both themes. There is no second meaning to pick up.
 *
 * Lazily, and not at module scope: both exporters are in `'use client'`
 * modules, which still evaluate on the server during SSR, where there is no
 * `document` to call `getComputedStyle` on.
 */
function familyFromToken(token: string, fallback: string): string {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return v === '' ? fallback : v;
}

/** The app's sans stack, resolved. Call inside the draw, after `fontsReady`. */
export function canvasFont(): string {
  return familyFromToken(
    '--font-sans',
    "'IBM Plex Sans', 'Segoe UI', system-ui, Arial, sans-serif",
  );
}

/** The app's mono stack, resolved. Call inside the draw, after `fontsReady`. */
export function canvasMono(): string {
  return familyFromToken('--font-mono', "'IBM Plex Mono', ui-monospace, Consolas, monospace");
}

/** Backing-store multiplier. Logical px in, retina px out. */
export const CANVAS_SCALE = 2;

/**
 * An offscreen 2D context at `CANVAS_SCALE`, with the alphabetic baseline the
 * callers' y arithmetic assumes.
 *
 * Await {@link fontsReady} BEFORE this if any text is measured — `clipText`
 * against a fallback face ellipsises at the wrong character count.
 */
export function prepareCanvas(
  width: number,
  height: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width * CANVAS_SCALE;
  canvas.height = height * CANVAS_SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2D context unavailable');
  ctx.scale(CANVAS_SCALE, CANVAS_SCALE);
  ctx.textBaseline = 'alphabetic';
  return { canvas, ctx };
}

/**
 * Never rejects: a browser without `document.fonts` still gets its PNG.
 *
 * `faces` are canvas font strings for weights that no page element draws, e.g.
 * `600 11px <family>`. `document.fonts.ready` only waits for faces something
 * has already requested, so a canvas-only weight would draw in the fallback.
 * `load` requests it and resolves once it is in.
 */
export async function fontsReady(faces: readonly string[] = []): Promise<void> {
  try {
    if (!('fonts' in document)) return;
    await Promise.all(faces.map((f) => document.fonts.load(f)));
    await document.fonts.ready;
  } catch {
    /* ignore */
  }
}
