// CSS parity: prove that a stylesheet reorganisation changed nothing.
//
//   npm run css:parity -- <baseline.css> <candidate.css>
//   npm run css:parity -- --save data/css-baseline.css   capture today's build
//
// The problem it existed for. Thirty-three stylesheets used to load in an order
// nobody had written down -- four base sheets imported by src/main.tsx (tokens,
// glass, recipes, app, in that order) and twenty-nine component sheets pulled in
// by co-located `import './X.css'`, so the cascade was a side effect of the
// module graph. Next.js chunks CSS per route and its own documentation warns
// that the order follows import order and can differ between dev and build. So
// the migration's largest silent risk was not a rule going missing; it was the
// same rules landing in a different order.
//
// That order is now stated in app/globals.css, which is the only stylesheet any
// module imports. This file is what proved the two equal, and what will prove
// the next reorganisation the same way.
//
// The technique is the one that proved the slice-4 CSS split lossless (see commit
// e59c7e1): normalise each sheet to a multiset of (at-rule context, selector,
// sorted declarations) and compare. It is stronger than sampling computed styles
// because it covers every rule rather than the ones a page happens to exercise.
//
// IT IS NO LONGER THE ONLY OPTION, and this comment used to say it was: "since
// this UI is built on backdrop-filter glass panels that hang headless
// screenshotting". The frost is deleted and nothing in the app is translucent,
// so headless capture works — playwright.config.ts now takes a screenshot on
// failure, and design/shoot-alt.mjs has been photographing this engine all
// week. The first argument above still stands on its own; the second was a
// constraint, and constraints expire.
//
// Note what this check cannot do, which is the reason screenshots matter now:
// it is BLIND TO CLASS RENAMES. A total restyle that renames every selector
// reports perfect parity. It compares two sheets, not two pictures.
//
// THREE CHECKS, because a pure multiset is blind to order:
//
//   1. IDENTITY   a rule present on one side and not the other, or present a
//                 different number of times. A gain or a loss. Always fails.
//   2. DECLARATION ORDER  one selector's rules, in document order, each rule's
//                 declarations in authored order. Catches a property declared
//                 twice, a shorthand and a longhand overlapping (`background`
//                 then `background-color` is not the same rule as the reverse),
//                 and a selector that owns two rules whose order swapped. Always
//                 fails; the checker cannot tell which reorderings are inert.
//   3. CASCADE ORDER  everything that declares the same property in the same
//                 at-rule context, as a `selector = value` sequence, swapping
//                 places. Reported always; FAILS only when the two have equal
//                 specificity and equal importance, because that is exactly when
//                 document order is what decides the computed value. When
//                 specificity differs, order cannot change the result, so the
//                 move is printed and does not fail.
//
// WHAT IT DOES NOT CATCH. Say so out loud, because a harness trusted past its
// range is worse than none:
//
//   * Which elements actually match. It compares stylesheets, not pages. A
//     selector that survives intact but whose class was renamed in the JSX reads
//     as perfect parity.
//   * Reordering between two DIFFERENT at-rule contexts that can both be true at
//     once -- a `@media (min-width: 700px)` block moving relative to a
//     `@media (prefers-color-scheme: dark)` block. Context is part of the key, so
//     rules are only ever compared within an identical context.
//   * What a custom property is FOR. `--accent` changing value shows up as one
//     changed declaration; every rule that resolves through it is unaffected on
//     paper and different on screen.
//   * A SHORTHAND and a LONGHAND on two different selectors trading places.
//     Check 3 groups by property name, so `.a { background: red }` moving past
//     `.b { background-color: blue }` shares no sequence with it and reports
//     nothing, even though an element matching both computes a different colour.
//     Check 2 does cover the pair inside ONE selector. This is the one asymmetry
//     in the three checks and it is a miss, not a false alarm -- the mitigation
//     is that a file-level reorder big enough to swap these also swaps
//     same-property pairs, which check 3 does see, so it is unlikely to ever be
//     the only signal. Do not rely on that if you are moving one rule by hand.
//   * Values that differ in text but not in effect (`0` vs `0px`, `white` vs
//     `#fff`, a different vendor's minifier). Those are reported as differences.
//     That is the safe direction -- a false alarm, never a miss.
//   * A DIFFERENT CSS COMPILER on the two sides. Learned in Phase 2, and worth
//     stating because it makes the tool look broken: Vite compiled with
//     postcss + esbuild, Next compiles with Lightning CSS, and Lightning
//     re-serialises declarations in its own canonical order, prefixes to its own
//     browser targets, and writes `@media (width <= 860px)` where postcss wrote
//     `max-width`. Handed one sheet from each, this reports ~350 identity and
//     ~290 declaration-order findings for a stylesheet whose source did not
//     change by a byte. Normalise BOTH sides through the same compiler first --
//     `lightningcss.transform({ minify: false })` over each file -- and the
//     residue is the real difference. Do not normalise only the baseline: the
//     point is symmetry, not a second dialect.
//     AND KNOW WHAT THAT COSTS. Normalising both sides also hides anything the
//     shared normaliser does to BOTH, and one of those is a real regression this
//     harness would otherwise have caught: Lightning treats a prefixed and an
//     unprefixed property as one, and keeps the LAST authored. Seven rules in
//     this repo said `backdrop-filter` then `-webkit-backdrop-filter`, so the
//     compiled sheet shipped only `-webkit-` and the frost vanished in Firefox.
//     The unnormalised run reported it (buried in 350 findings); the normalised
//     run reported nothing, because it had done the same thing to the baseline.
//     So: read the noisy run for property SETS, the normalised run for ORDER.
//   * CSS NESTING is refused rather than mishandled. Resolving `&` is a feature,
//     not a normalisation, and quietly dropping a nested block would be the worst
//     kind of miss -- so a nested rule throws. Today's 33 sheets contain none;
//     Next 16 compiles CSS with Lightning CSS, which may emit some.
//   * `@import`ed sheets. The file handed in is the file compared. A Vite build
//     has already inlined and de-duplicated them, so this only bites if you point
//     it at source.
//   * Specificity of `:is()` / `:has()` / `:not()` arguments is computed from the
//     most specific argument, and `:nth-child(… of S)` is approximated. Correct
//     for everything this codebase writes, and check 3 only uses specificity to
//     decide whether a move FAILS or is merely reported -- so an approximation
//     here downgrades a finding to informational, it never removes one.

import { copyFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Where the build leaves its stylesheet. `dist/assets` was Vite's; Phase 2 moved
// the app to Next, whose production CSS lands in .next/static/chunks alongside
// the JS. Both are checked, Next first, so a baseline captured before the
// migration and a candidate captured after go to the same command.
//
// NOT .next/dev/static/chunks, which is where a running dev server writes ONE
// FILE PER SHEET — 35 of them, unbundled. Pointing this at those would compare a
// fragment and call it the stylesheet.
const BUILT_CSS_DIRS = [
  path.join(ROOT, '.next', 'static', 'chunks'),
  path.join(ROOT, 'dist', 'assets'),
];

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

const collapse = (s) => s.replace(/\s+/g, ' ').trim();

/** Walk `text`, calling `fn` only on the stretches that are outside '…' and "…". */
function outsideStrings(text, fn) {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const quote = text.indexOf("'", i);
    const dquote = text.indexOf('"', i);
    const next = quote === -1 ? dquote : dquote === -1 ? quote : Math.min(quote, dquote);
    if (next === -1) return out + fn(text.slice(i));
    out += fn(text.slice(i, next));
    const close = text.indexOf(text[next], next + 1);
    if (close === -1) return out + text.slice(next); // unterminated: leave it alone
    out += text.slice(next, close + 1);
    i = close + 1;
  }
  return out;
}

/** `#AbC` -> `#aabbcc`, `#ABCD` -> `#aabbccdd`, `#FFEEDD` -> `#ffeedd`. */
function normalizeHex(chunk) {
  return chunk.replace(/#([0-9a-fA-F]{3,8})\b/g, (whole, digits) => {
    const lower = digits.toLowerCase();
    if (lower.length === 3 || lower.length === 4) {
      return `#${[...lower].map((d) => d + d).join('')}`;
    }
    return `#${lower}`;
  });
}

/**
 * The two normalisations applied to a declaration value: whitespace, and hex
 * colour spelling. Everything else is compared verbatim, on purpose -- guessing
 * that two different texts mean the same thing is how a harness starts lying.
 */
function normalizeValue(value) {
  return outsideStrings(collapse(value), normalizeHex);
}

/** Property names are case-insensitive; custom properties are not. */
function normalizeProp(prop) {
  const trimmed = prop.trim();
  return trimmed.startsWith('--') ? trimmed : trimmed.toLowerCase();
}

/**
 * Even out combinator spacing (`a>b` and `a > b` are one selector) without
 * touching `[href~="x"]` or `:nth-child(2n+1)`, where the same characters mean
 * something else. Only depth 0, outside strings.
 */
function normalizeSelector(selector) {
  let out = '';
  let depth = 0;
  let quote = null;
  for (const ch of collapse(selector)) {
    if (quote) {
      out += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (depth === 0 && (ch === '>' || ch === '+' || ch === '~')) {
      out = `${out.trimEnd()} ${ch} `;
      continue;
    }
    out += ch;
  }
  return collapse(out);
}

/** `@media (min-width: 700px)` and `@media (min-width:700px)` are one context. */
function normalizeAtRule(node) {
  const params = outsideStrings(collapse(node.params), (chunk) =>
    chunk.replace(/\s*([:,])\s*/g, '$1'),
  );
  return params ? `@${node.name.toLowerCase()} ${params}` : `@${node.name.toLowerCase()}`;
}

// ---------------------------------------------------------------------------
// Specificity
// ---------------------------------------------------------------------------

/** Pseudo-classes whose specificity is that of their most specific argument. */
const MOST_SPECIFIC_ARG = new Set(['is', 'not', 'has', 'matches', '-moz-any', '-webkit-any']);

/**
 * The four pseudo-ELEMENTS CSS2 spelled with one colon. `.p:before` and
 * `.p::before` are the same selector and must land in the same specificity
 * bucket, or a swap between the two spellings reports as inert when it is not.
 */
const LEGACY_PSEUDO_ELEMENTS = new Set(['before', 'after', 'first-line', 'first-letter']);

const addSpec = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const maxSpec = (a, b) => (compareSpec(a, b) >= 0 ? a : b);
const compareSpec = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** Split `a, b(c, d)` on the commas that are at depth 0. */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let current = '';
  let quote = null;
  for (const ch of text) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** `[ids, classes/attributes/pseudo-classes, elements/pseudo-elements]`. */
export function specificity(selector) {
  let spec = [0, 0, 0];
  const text = selector.trim();
  let i = 0;

  const readIdent = () => {
    const match = /^[-\w\u00A0-\uFFFF\\]+/.exec(text.slice(i));
    if (!match) return '';
    i += match[0].length;
    return match[0];
  };

  /** Consume a balanced `(...)` starting at `i`, returning its contents. */
  const readArgs = () => {
    if (text[i] !== '(') return null;
    let depth = 0;
    const start = i + 1;
    let quote = null;
    for (; i < text.length; i += 1) {
      const ch = text[i];
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) {
          const args = text.slice(start, i);
          i += 1;
          return args;
        }
      }
    }
    return text.slice(start); // unbalanced: take the rest
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === '#') {
      i += 1;
      readIdent();
      spec = addSpec(spec, [1, 0, 0]);
    } else if (ch === '.') {
      i += 1;
      readIdent();
      spec = addSpec(spec, [0, 1, 0]);
    } else if (ch === '[') {
      readArgsBracket();
      spec = addSpec(spec, [0, 1, 0]);
    } else if (ch === ':') {
      const isElement = text[i + 1] === ':';
      i += isElement ? 2 : 1;
      const name = readIdent().toLowerCase();
      const args = readArgs();
      if (!isElement && name === 'where') {
        // Contributes nothing, by definition.
      } else if (!isElement && MOST_SPECIFIC_ARG.has(name) && args !== null) {
        spec = addSpec(
          spec,
          splitTopLevel(args).reduce((best, arg) => maxSpec(best, specificity(arg)), [0, 0, 0]),
        );
      } else if (isElement || LEGACY_PSEUDO_ELEMENTS.has(name)) {
        spec = addSpec(spec, [0, 0, 1]);
      } else {
        spec = addSpec(spec, [0, 1, 0]);
        // `:nth-child(2n of .a)` also counts its `of` selector. Approximated:
        // the pseudo-class itself is counted above, the argument is added here.
        const of = args === null ? null : /\bof\s+(.+)$/s.exec(args);
        if (of) spec = addSpec(spec, specificity(of[1]));
      }
    } else if (ch === '*' || ch === '>' || ch === '+' || ch === '~' || ch === ' ' || ch === ',') {
      i += 1;
    } else if (/[-\w\u00A0-\uFFFF\\|]/.test(ch)) {
      readIdent();
      if (text[i] === '|') {
        i += 1; // namespace prefix: the element name follows
        readIdent();
      }
      spec = addSpec(spec, [0, 0, 1]);
    } else {
      i += 1;
    }
  }

  /** `[attr="v"]` — consume to the matching `]`, quotes included. */
  function readArgsBracket() {
    let quote = null;
    for (i += 1; i < text.length; i += 1) {
      const c = text[i];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ']') {
        i += 1;
        return;
      }
    }
  }

  return spec;
}

// ---------------------------------------------------------------------------
// Sheet -> entries
// ---------------------------------------------------------------------------

/**
 * One entry per (context, selector) pair. A grouped rule (`a, b { … }`) becomes
 * two entries: splitting or joining a selector list is genuinely lossless, and
 * this is the representation that says so.
 */
export function normalizeSheet(css) {
  const entries = [];
  const root = postcss.parse(css);
  let index = 0;

  const declarationsOf = (node) =>
    node.nodes
      ?.filter((child) => child.type === 'decl')
      .map((decl) => ({
        prop: normalizeProp(decl.prop),
        value: normalizeValue(decl.value),
        important: Boolean(decl.important),
      })) ?? [];

  const asText = (decls) =>
    decls.map((d) => `${d.prop}:${d.value}${d.important ? ' !important' : ''}`).join('; ');

  const byText = (a, b) => {
    const left = `${a.prop}:${a.value}`;
    const right = `${b.prop}:${b.value}`;
    return left < right ? -1 : left > right ? 1 : 0;
  };

  const push = (context, selector, decls, cascades) => {
    entries.push({
      context,
      selector,
      ordered: asText(decls),
      sorted: asText([...decls].toSorted(byText)),
      declarations: decls,
      specificity: cascades ? specificity(selector) : null,
      index: index++,
      cascades,
    });
  };

  const walk = (container, contextParts) => {
    const context = contextParts.join(' ');
    for (const node of container.nodes ?? []) {
      if (node.type === 'rule') {
        // Loud rather than lossy. `declarationsOf` takes a rule's direct `decl`
        // children, so a nested block would simply not be in the output and the
        // comparison would call two different stylesheets equal.
        if (node.nodes?.some((child) => child.type !== 'decl' && child.type !== 'comment')) {
          throw new Error(
            `nested rules are not supported: "${node.selector}" contains a block. ` +
              `Resolving & is a feature this harness does not have, and dropping the ` +
              `block silently would make two different stylesheets compare equal.`,
          );
        }
        // Keyframe steps and @font-face descriptors are ordered but do not
        // cascade by specificity, so they are compared and never classified.
        const cascades = !contextParts.some((part) => part.startsWith('@keyframes'));
        for (const selector of node.selectors) {
          push(context, normalizeSelector(selector), declarationsOf(node), cascades);
        }
      } else if (node.type === 'atrule') {
        const label = normalizeAtRule(node);
        if (node.nodes === undefined) {
          push(context, label, [], false); // @import, @charset, @namespace
        } else if (node.nodes.some((child) => child.type === 'decl')) {
          push(context, label, declarationsOf(node), false); // @font-face, @page
        } else {
          walk(node, [...contextParts, label]);
        }
      }
    }
  };

  walk(root, []);
  return entries;
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

const SEP = '\u0000';
// SEP is NUL because every part of a composite key can itself contain spaces,
// commas and braces: `@media (min-width:700px)` and `.a .b > .c` are ordinary
// field values here, so no printable character is safe as a delimiter.
const specKey = (spec) => (spec === null ? '-' : spec.join(','));

function countBy(items, keyOf) {
  const counts = new Map();
  for (const item of items) {
    const key = keyOf(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    const bucket = groups.get(key);
    if (bucket) bucket.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

const identityKey = (e) => `${e.context}${SEP}${e.selector}${SEP}${e.sorted}`;
const matchedKey = (e) => `${e.context}${SEP}${e.selector}`;
const describe = (e) => (e.context ? `${e.context} { ${e.selector} }` : e.selector);

/**
 * Property sequences: everything that declares `prop` in one at-rule context,
 * in document order.
 *
 * `strict` also keys on importance and specificity, so every sequence in it is a
 * set of declarations where NOTHING but document order picks the winner — any
 * change to one of those sequences changes a computed value. `loose` keys on the
 * property alone, so a change to one of those is a move whose effect the
 * specificity rules may well absorb.
 */
function cascadeIndex(entries) {
  const strict = new Map();
  const loose = new Map();
  const append = (map, key, value) => {
    const bucket = map.get(key);
    if (bucket) bucket.push(value);
    else map.set(key, [value]);
  };

  for (const entry of entries) {
    if (!entry.cascades) continue;
    for (const decl of entry.declarations) {
      const base = `${entry.context}${SEP}${decl.prop}`;
      const bang = decl.important ? '!' : '';
      // The VALUE is part of the sequence element, not just the selector. A
      // stylesheet that says `.a { color: red }` early and `.a { color: green }`
      // late has two entries with one selector; keyed on the selector alone,
      // swapping them leaves the sequence `.a -> .a` either way and the colour
      // silently flips.
      const at = `${entry.selector} = ${decl.value}`;
      append(strict, `${base}${SEP}${bang}${SEP}${specKey(entry.specificity)}`, at);
      append(loose, base, `${bang}${at} (${specKey(entry.specificity)})`);
    }
  }
  return { strict, loose };
}

/**
 * The items that had to MOVE to turn `a` into `b`: everything outside the two
 * sequences' longest common subsequence.
 *
 * Reporting the moved items rather than the two sequences is the difference
 * between a usable finding and 200 selectors on one line. One rule hoisted to the
 * top of a stylesheet reorders every sequence it appears in, and the honest
 * summary of that is "this one rule moved", not "these 200 are all in new places".
 */
function movedItems(a, b) {
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] =
        a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const keptLeft = new Set();
  const keptRight = new Set();
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      keptLeft.add(i);
      keptRight.add(j);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) i += 1;
    else j += 1;
  }
  const to = new Map(b.map((value, index) => [value, index]));
  return a
    .map((value, index) => ({ value, from: index, to: to.get(value) ?? -1 }))
    .filter((_, index) => !keptLeft.has(index));
}

/**
 * Every key whose value sequence was REORDERED.
 *
 * Restricted to the values present on both sides on purpose: a value that only
 * exists in one sheet is a rule gained or lost, which check 1 already reports in
 * one line rather than once per property that rule declared.
 */
function reorderedSequences(a, b) {
  const findings = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const inRight = new Set(b.get(key) ?? []);
    const inLeft = new Set(a.get(key) ?? []);
    const left = (a.get(key) ?? []).filter((v) => inRight.has(v));
    const right = (b.get(key) ?? []).filter((v) => inLeft.has(v));
    // Unequal lengths mean a rule was duplicated or de-duplicated: check 1's.
    if (left.length !== right.length) continue;
    if (left.every((v, i) => v === right[i])) continue;
    findings.push({ key, moves: movedItems(left, right), total: left.length });
  }
  return findings;
}

export function compareSheets(baselineCss, candidateCss) {
  const baseline = normalizeSheet(baselineCss);
  const candidate = normalizeSheet(candidateCss);

  // 1. Identity.
  const baseCounts = countBy(baseline, identityKey);
  const candCounts = countBy(candidate, identityKey);
  const baseByKey = groupBy(baseline, identityKey);
  const candByKey = groupBy(candidate, identityKey);
  const identity = [];
  for (const key of new Set([...baseCounts.keys(), ...candCounts.keys()])) {
    const before = baseCounts.get(key) ?? 0;
    const after = candCounts.get(key) ?? 0;
    if (before === after) continue;
    const sample = (baseByKey.get(key) ?? candByKey.get(key))[0];
    identity.push({ entry: sample, before, after });
  }

  // 2. Declaration order for a selector: the rules it owns, in document order,
  //    each rule's declarations in authored order. Two things live here — a
  //    selector's declarations shuffled inside one rule, and a selector that owns
  //    two rules whose order swapped. Both change what the browser computes and
  //    neither shows up in a multiset.
  const baseOrders = groupBy(baseline, matchedKey);
  const candOrders = groupBy(candidate, matchedKey);
  const declarationOrder = [];
  for (const [key, before] of baseOrders) {
    const after = candOrders.get(key);
    if (!after) continue;
    const beforeOrdered = before.map((e) => e.ordered);
    const afterOrdered = after.map((e) => e.ordered);
    if (beforeOrdered.join(SEP) === afterOrdered.join(SEP)) continue;
    // Only a reordering, not a content change: identity already covers content,
    // and reporting one change twice makes both reports harder to read.
    const asMultiset = (entries) =>
      entries
        .map((e) => e.sorted)
        .sort()
        .join(SEP);
    if (asMultiset(before) === asMultiset(after)) {
      declarationOrder.push({ entry: before[0], before: beforeOrdered, after: afterOrdered });
    }
  }

  // 3. Cascade order.
  const baseCascade = cascadeIndex(baseline);
  const candCascade = cascadeIndex(candidate);
  const deciding = reorderedSequences(baseCascade.strict, candCascade.strict);
  const informational = reorderedSequences(baseCascade.loose, candCascade.loose).filter(
    ({ key }) => !deciding.some((d) => d.key.startsWith(`${key}${SEP}`)),
  );

  return {
    baseline,
    candidate,
    identity,
    declarationOrder,
    cascadeDeciding: deciding,
    cascadeInformational: informational,
    ok: identity.length === 0 && declarationOrder.length === 0 && deciding.length === 0,
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const LIMIT = 40;

function report(lines, label) {
  if (lines.length === 0) return;
  console.error(`\n${label} (${lines.length})`);
  for (const line of lines.slice(0, LIMIT)) console.error(`  ${line}`);
  if (lines.length > LIMIT) console.error(`  ... and ${lines.length - LIMIT} more`);
}

/**
 * The single stylesheet the build emits.
 *
 * One is not an accident: app/globals.css is the only stylesheet any module
 * imports, so there is one CSS module in the graph and one chunk out of it. If
 * this ever finds two, a component has grown an `import './X.css'` back and the
 * cascade is a function of the module graph again -- which is the thing
 * app/globals.css exists to prevent. Failing here is the alarm.
 */
function builtStylesheet() {
  const found = BUILT_CSS_DIRS.map((dir) => {
    try {
      return { dir, files: readdirSync(dir).filter((f) => f.endsWith('.css')) };
    } catch {
      return { dir, files: [] };
    }
  }).find((entry) => entry.files.length > 0);

  if (!found) {
    console.error(
      'no built stylesheet in ' +
        BUILT_CSS_DIRS.map((d) => path.relative(ROOT, d)).join(' or ') +
        ' -- run `npm run build` first',
    );
    process.exit(1);
  }
  if (found.files.length !== 1) {
    console.error(
      `expected exactly one stylesheet in ${path.relative(ROOT, found.dir)}, found ${found.files.length}. ` +
        `A build that splits CSS has to be compared chunk by chunk, in the order the ` +
        `page loads them -- pass the files explicitly.`,
    );
    process.exit(1);
  }
  return path.join(found.dir, found.files[0]);
}

function main(argv) {
  const saveAt = argv.indexOf('--save');
  if (saveAt !== -1) {
    const dest = argv[saveAt + 1];
    if (!dest) {
      console.error('--save needs a destination, e.g. `--save data/css-baseline.css`');
      process.exit(1);
    }
    const source = builtStylesheet();
    copyFileSync(source, path.resolve(ROOT, dest));
    console.log(`captured ${path.relative(ROOT, source)} as ${dest}`);
    return;
  }

  const [baselineArg, candidateArg] = argv.filter((a) => !a.startsWith('--'));
  if (!baselineArg) {
    console.error('usage: npm run css:parity -- <baseline.css> [candidate.css]');
    process.exit(1);
  }
  const baselineFile = path.resolve(ROOT, baselineArg);
  const candidateFile = candidateArg ? path.resolve(ROOT, candidateArg) : builtStylesheet();

  const result = compareSheets(
    readFileSync(baselineFile, 'utf8'),
    readFileSync(candidateFile, 'utf8'),
  );

  console.log(`baseline  ${path.relative(ROOT, baselineFile)}  ${result.baseline.length} rules`);
  console.log(`candidate ${path.relative(ROOT, candidateFile)}  ${result.candidate.length} rules`);

  report(
    result.identity.map(
      ({ entry, before, after }) => `${describe(entry)} — ${before}x before, ${after}x after`,
    ),
    'RULES GAINED OR LOST',
  );
  report(
    result.declarationOrder.map(
      ({ entry, before, after }) =>
        `${describe(entry)}\n      before: ${before.join(' | ')}\n      after:  ${after.join(' | ')}`,
    ),
    'DECLARATION ORDER CHANGED FOR A SELECTOR',
  );

  const cascadeLine = ({ key, moves, total }, withSpecificity) => {
    const [context, prop, bang, spec] = key.split(SEP);
    const where = `${context || '(top level)'} ${prop}${withSpecificity ? `${bang} @${spec}` : ''}`;
    const shown = moves
      .slice(0, 6)
      .map(({ value, from, to }) => `\n      ${value}: #${from} -> #${to}`)
      .join('');
    const rest = moves.length > 6 ? `\n      ... and ${moves.length - 6} more` : '';
    return `${where} — ${moves.length} of ${total} moved${shown}${rest}`;
  };

  report(
    result.cascadeDeciding.map((finding) => cascadeLine(finding, true)),
    'CASCADE ORDER CHANGED WHERE ORDER DECIDES',
  );
  report(
    result.cascadeInformational.map((finding) => cascadeLine(finding, false)),
    'CASCADE ORDER CHANGED, SPECIFICITY DECIDES (not a failure)',
  );

  if (!result.ok) {
    console.error('\nstylesheets are NOT equivalent');
    process.exit(1);
  }
  console.log('stylesheets are equivalent');
}

// Resolved on both sides: `node scripts\css-parity.mjs` and `node ./scripts/…`
// reach the same file by different strings, and a guard that quietly answered
// "not me" would turn `npm run css:parity` into a silent `exit 0` -- which is
// the failure this whole file exists to prevent. css-parity.test.mjs spawns the
// CLI in a real process so the guard cannot rot.
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === import.meta.filename) {
  main(process.argv.slice(2));
}
