/*
 * specificity.test.mjs — make the selector that keeps winning by accident
 * declare what it weighs.
 *
 * FIVE TIMES IN ONE WEEK, the same shape: a rule correct in isolation
 * outranking a rule correct in intent, because `:not(a):not(b)` is not one
 * class — it is the SUM of its arguments. Every instance cost somebody an
 * hour, and not one of them was visible to any gate:
 *
 *   - `.cds--data-table td` beat a bare `.c-def`, so the deficit ink never
 *     painted in any table, on any screen, for two rounds.
 *   - `[data-theme='dark'] .tag` (0,2,0) ate `.tag--cut` (0,1,0), so a
 *     contract cut-off repainted as the interactive funding chip in dark only.
 *   - `.meter--deficit > i` tied with `.meter > i` and lost on source order,
 *     so every semantic bar in the app rendered grey.
 *   - A (0,4,0) override of the shell's (0,5,0) ultrawide rule rendered
 *     IDENTICALLY to no override at all, and was caught by re-measuring a
 *     pixel distance rather than by reading the sheet.
 *   - `.rm-tbl__out` (0,1,0) under `.rm-tbl thead th` (0,1,1).
 *
 * The general problem — "specificity is hard" — is not lintable. This one is.
 * Every instance above involved a selector whose weight was not obvious by
 * eye, and in four of five cases the author had written a comment reasoning
 * about it and still got the arithmetic wrong or did not do it at all.
 *
 * SO THE RULE IS: a selector carrying two or more `:not()`, `:is()` or
 * `:has()` must state its computed specificity in a comment near it, as a
 * `(a,b,c)` tuple. This test computes the real value and fails if the comment
 * is missing or disagrees. It does not ask for a justification — it asks the
 * author to COUNT, which is the step all five skipped.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();

function sheets(dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) sheets(p, out);
    else if (e.endsWith('.css')) out.push(p);
  }
  return out;
}

/** Comments removed, but every removed character replaced by a space so that
 *  byte offsets — and therefore line numbers — survive exactly. */
function blankComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

/**
 * (ids, classes, elements) for one compound selector.
 *
 * A functional pseudo-class takes the specificity of its MOST SPECIFIC
 * argument, and `:not(a):not(b)` is two of them, which is the whole point of
 * this file. `:where()` contributes zero — that is what it is for.
 */
function specificity(sel) {
  let s = sel;
  let a = 0,
    b = 0,
    c = 0;

  // Functional pseudo-classes, innermost first.
  for (;;) {
    const m = /:(not|is|has|matches)\(([^()]*)\)/i.exec(s);
    if (!m) break;
    const inner = m[2]
      .split(',')
      .map((x) => specificity(x.trim()))
      .sort((p, q) => q[0] - p[0] || q[1] - p[1] || q[2] - p[2])[0] ?? [0, 0, 0];
    a += inner[0];
    b += inner[1];
    c += inner[2];
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
  }
  s = s.replace(/:where\([^()]*\)/gi, ' ');

  a += (s.match(/#[\w-]+/g) ?? []).length;
  s = s.replace(/#[\w-]+/g, ' ');
  b += (s.match(/\.[\w-]+/g) ?? []).length;
  s = s.replace(/\.[\w-]+/g, ' ');
  b += (s.match(/\[[^\]]*\]/g) ?? []).length;
  s = s.replace(/\[[^\]]*\]/g, ' ');
  // Pseudo-ELEMENTS count as elements; remaining pseudo-classes as classes.
  c += (s.match(/::[\w-]+/g) ?? []).length;
  s = s.replace(/::[\w-]+/g, ' ');
  b += (s.match(/:[\w-]+/g) ?? []).length;
  s = s.replace(/:[\w-]+/g, ' ');
  c += (s.match(/\b[a-z][\w-]*/gi) ?? []).length;

  return [a, b, c];
}

const FUNCTIONAL = /:(?:not|is|has|matches)\(/gi;

/** Findings for one sheet. Exported shape so the self-test drives the same
 *  code path the repository scan does, rather than a lookalike. */
function scan(label, raw) {
  const out = [];
  {
    const bare = blankComments(raw);
    // Every selector list: text before a `{` that is not an at-rule.
    //
    // THE CHARACTER CLASS MUST ADMIT PARENTHESES, and the first version of
    // this file did not. `[^{}();]+` excluded `(` and `)` to keep at-rule
    // preludes out — which excludes every selector containing `:not(…)`, i.e.
    // exactly the ones this test exists to find. It passed on the whole
    // repository and on a deliberately planted violation, reporting zero
    // because it could not see rather than because there was nothing there.
    // The ninth instance on this project of a checker that was wrong in the
    // direction that reports clean, and the reason the planted probe below
    // is part of the test rather than something I ran once by hand.
    for (const m of bare.matchAll(/([^{}]+)\{/g)) {
      const list = m[1];
      if (list.trimStart().startsWith('@')) continue;
      const line = bare.slice(0, m.index).split('\n').length;
      for (const sel of list.split(',')) {
        const trimmed = sel.trim();
        if (!trimmed) continue;
        FUNCTIONAL.lastIndex = 0;
        if ((trimmed.match(FUNCTIONAL) ?? []).length < 2) continue;
        const [a, b, c] = specificity(trimmed);
        // The counted tuple must appear in a comment within the 30 lines
        // above the rule — far enough for a block comment, near enough that
        // it is about this selector.
        // THE WINDOW HAS TO INCLUDE THE MATCH, not stop at it. Comments are
        // blanked in `bare` but keep their length, so a comment sitting
        // immediately above a rule is INSIDE this selector run rather than
        // before it — slicing `raw` up to `m.index` therefore excluded
        // precisely the comment being looked for, and the counted case
        // failed. Caught by the self-test, which is the second bug it found
        // in this detector before the detector found anything in the repo.
        const from = Math.max(0, m.index - 2600);
        const context = raw.slice(from, m.index + m[1].length);
        const want = new RegExp(`\\(\\s*${a}\\s*,\\s*${b}\\s*,\\s*${c}\\s*\\)`);
        if (!want.test(context)) {
          out.push(
            `${label}:${line}  ` +
              `${trimmed.replace(/\s+/g, ' ')}  computes (${a},${b},${c}) ` +
              `and no comment above it says so`,
          );
        }
      }
    }
  }
  return out;
}

function findings() {
  const out = [];
  for (const file of sheets(join(ROOT, 'src')).concat(sheets(join(ROOT, 'app')))) {
    out.push(...scan(relative(ROOT, file).replace(/\\/g, '/'), readFileSync(file, 'utf8')));
  }
  return out;
}

describe('a selector with two or more :not()/:is()/:has() states its weight', () => {
  it('because five rules in one week won or lost by accident', () => {
    const bad = findings();
    expect(bad, `\n${bad.join('\n')}\n`).toEqual([]);
  });

  it('can actually fail — the detector is checked, not assumed', () => {
    // The first version of findings() reported zero on the whole repo AND on
    // a planted violation, because its selector regex excluded parentheses.
    // A gate that cannot fail is indistinguishable from a codebase with no
    // faults, and this project has now shipped that mistake nine times. So
    // the planted case lives in the suite rather than in somebody's shell
    // history: `scan()` is the same code path `findings()` uses.
    const planted = scan('__probe.css', '.a:not(.b):not(.c) .d { color: red; }');
    expect(planted).toHaveLength(1);
    expect(planted[0]).toContain('computes (0,4,0)');

    // And the comment satisfies it, so the rule is escapable by counting.
    const counted = scan(
      '__probe.css',
      '/* (0,4,0) — counted. */\n.a:not(.b):not(.c) .d { color: red; }',
    );
    expect(counted).toEqual([]);
  });

  it('computes specificity the way the cascade does', () => {
    // The five real cases, as a check on the checker. Hand-computed values
    // have been wrong on this project every single time, so these are the
    // ones the cascade actually produced, confirmed by which rule won.
    expect(specificity('.shell:has(.layout) .shell__content > :not(.layout):not(.meas)')).toEqual([
      0, 5, 0,
    ]);
    expect(specificity('.shell:has(.layout) .shell__content > .band.page-inset.rm-field')).toEqual([
      0, 6, 0,
    ]);
    expect(specificity("[data-theme='dark'] .tag")).toEqual([0, 2, 0]);
    expect(specificity('.tag--cut')).toEqual([0, 1, 0]);
    expect(specificity('.meter--deficit > i')).toEqual([0, 1, 1]);
    expect(specificity('.rm-tbl thead th')).toEqual([0, 1, 2]);
    // :where() is the escape hatch and must weigh nothing.
    expect(specificity(':where(.a, .b, .c) .d')).toEqual([0, 1, 0]);
  });
});

describe('Project Planning pages out-weigh the shell’s ultrawide cap', () => {
  it('overrides `.shell__content > :not(.layout):not(.meas)` (0,3,0) with (0,4,0)', () => {
    // The shell caps every non-grid child at --page-col from 2560px. Project Planning
    // lifts it so its pages fill the nav's frame (timelines.css, "THE PAGE FILLS THE
    // NAV'S FRAME"). A three-class override TIES at (0,3,0) and loses or wins by sheet
    // order, so the weight is written down here and checked against both files.
    const cap = specificity('.shell__content > :not(.layout):not(.meas)');
    const page = specificity('.tl-root .tl-main > .tl-root.tl-page');
    expect(cap).toEqual([0, 3, 0]);
    expect(page).toEqual([0, 4, 0]);
    expect(page[1]).toBeGreaterThan(cap[1]);

    const css = readFileSync(join(ROOT, 'src/features/timelines/timelines.css'), 'utf8');
    expect(css).toContain('.tl-root .tl-main > .tl-root.tl-page');
    expect(css).toContain('(0,4,0)');
    // The bleed is gone: nothing widens a page past the content box.
    expect(css).not.toContain('100vw - var(--page-max)');
  });
});
