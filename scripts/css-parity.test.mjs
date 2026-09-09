// The parity harness is the thing that will be TRUSTED when the Next.js build
// replaces the Vite one, so it gets the same treatment as anything else load
// bearing: cases that must pass, and — more importantly — cases that must fail.
// A checker nobody has watched fail is indistinguishable from `exit 0`.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compareSheets, normalizeSheet, specificity } from './css-parity.mjs';

const SCRIPT = fileURLToPath(new URL('./css-parity.mjs', import.meta.url));

const sortedOf = (css) => normalizeSheet(css).map((e) => `${e.context}|${e.selector}|${e.sorted}`);

describe('specificity', () => {
  it('counts ids, classes and elements', () => {
    expect(specificity('#a')).toEqual([1, 0, 0]);
    expect(specificity('.a')).toEqual([0, 1, 0]);
    expect(specificity('div')).toEqual([0, 0, 1]);
    expect(specificity('*')).toEqual([0, 0, 0]);
    expect(specificity('.a > .b + .c')).toEqual([0, 3, 0]);
    expect(specificity('a::before')).toEqual([0, 0, 2]);
    expect(specificity('[href~="x"]')).toEqual([0, 1, 0]);
  });

  it('takes :not / :is from their most specific argument and :where from nothing', () => {
    // The real selector from src/styles/tokens.css.
    expect(specificity(":root:not([data-theme='light']):not([data-theme='dark'])")).toEqual([
      0, 3, 0,
    ]);
    expect(specificity(':is(.a, #b)')).toEqual([1, 0, 0]);
    expect(specificity(':where(.a, #b)')).toEqual([0, 0, 0]);
  });

  it('reads the four one-colon CSS2 pseudo-elements as elements', () => {
    // `.p:before` and `.p::before` are the same selector. Counting the legacy
    // spelling as a pseudo-CLASS puts them in different specificity buckets, and
    // a swap between the two spellings then reports as inert when it decides.
    expect(specificity('.p:before')).toEqual(specificity('.p::before'));
    expect(specificity(':first-line')).toEqual([0, 0, 1]);
    // Still a pseudo-class, and still counted as one.
    expect(specificity(':hover')).toEqual([0, 1, 0]);
  });
});

describe('normalizeSheet', () => {
  it('explodes a grouped selector, because splitting one is lossless', () => {
    const grouped = sortedOf('.a, .b { color: red }');
    expect(grouped).toHaveLength(2);
    expect(grouped).toEqual(sortedOf('.a { color: red } .b { color: red }'));
  });

  it('ignores whitespace, hex spelling and combinator spacing', () => {
    expect(sortedOf('.a>.b{color:#FFF}')).toEqual(sortedOf('.a > .b {\n  color: #ffffff;\n}'));
  });

  it('keeps the at-rule context, so the same selector in two contexts is two rules', () => {
    const entries = normalizeSheet('.a { color: red } @media print { .a { color: red } }');
    expect(entries.map((e) => e.context)).toEqual(['', '@media print']);
  });

  it('does not treat a hex-looking string inside quotes as a colour', () => {
    const [entry] = normalizeSheet('.a { content: "#ABC" }');
    expect(entry.sorted).toBe('content:"#ABC"');
  });

  it('refuses a nested rule rather than dropping it', () => {
    // The dangerous version of this bug is silent: a nested block simply is not
    // in the output, and two different stylesheets compare equal. Next 16
    // compiles CSS with Lightning CSS, which may emit nesting this build does not.
    expect(() => normalizeSheet('.a { color: red; &:hover { color: blue } }')).toThrow(/nested/);
    expect(() => normalizeSheet('.a { color: red; @media print { color: blue } }')).toThrow(
      /nested/,
    );
    // A comment beside the declarations is not a nested block.
    expect(() => normalizeSheet('.a { /* fine */ color: red }')).not.toThrow();
  });
});

describe('compareSheets', () => {
  it('passes when only the formatting differs', () => {
    const result = compareSheets('.a{color:red;margin:0}', '.a {\n  color: red;\n  margin: 0;\n}');
    expect(result.ok).toBe(true);
  });

  it('fails when a rule is lost', () => {
    const result = compareSheets('.a{color:red}.b{color:blue}', '.a{color:red}');
    expect(result.ok).toBe(false);
    expect(result.identity).toHaveLength(1);
    expect(result.identity[0]).toMatchObject({ before: 1, after: 0 });
    expect(result.identity[0].entry.selector).toBe('.b');
  });

  it('fails when declarations are reordered inside one selector', () => {
    // `background` then `background-color` is not the same rule as the reverse.
    const result = compareSheets(
      '.a{background:red;background-color:blue}',
      '.a{background-color:blue;background:red}',
    );
    expect(result.ok).toBe(false);
    expect(result.identity).toEqual([]);
    expect(result.declarationOrder).toHaveLength(1);
    expect(result.declarationOrder[0].entry.selector).toBe('.a');
  });

  it('fails when two equal-specificity rules swap, because order is what decides', () => {
    const result = compareSheets('.a{color:red}.b{color:blue}', '.b{color:blue}.a{color:red}');
    expect(result.ok).toBe(false);
    expect(result.identity).toEqual([]);
    expect(result.cascadeDeciding).toHaveLength(1);
    // Only what moved, not both whole sequences — one rule hoisted to the top of
    // a stylesheet reorders every sequence it appears in.
    expect(result.cascadeDeciding[0].moves).toEqual([{ value: '.a = red', from: 0, to: 1 }]);
    // Reported once, under the finding that actually fails.
    expect(result.cascadeInformational).toEqual([]);
  });

  it('leaves a lost rule to check 1 instead of repeating it per property', () => {
    // `.b` declares two properties. Reporting its absence three times — once as a
    // lost rule and once per cascade sequence it dropped out of — is noise.
    const result = compareSheets('.a{color:red}.b{color:blue;margin:0}', '.a{color:red}');
    expect(result.identity).toHaveLength(1);
    expect(result.cascadeDeciding).toEqual([]);
    expect(result.cascadeInformational).toEqual([]);
  });

  it('catches one selector whose two rules swapped, which no multiset can see', () => {
    // `.a` is green here and red there, and the multiset is identical either way:
    // same two rules, same one selector, same two values. Only the sequence
    // knows, and only if the sequence carries the value as well as the selector.
    const result = compareSheets(
      '.a{color:red}.b{color:blue}.a{color:green}',
      '.a{color:green}.b{color:blue}.a{color:red}',
    );
    expect(result.ok).toBe(false);
    expect(result.identity).toEqual([]);
    expect(result.declarationOrder).toHaveLength(1);
    expect(result.cascadeDeciding).toHaveLength(1);
  });

  it('reports, but does not fail, a swap that specificity already decides', () => {
    const result = compareSheets('.a{color:red}#b{color:blue}', '#b{color:blue}.a{color:red}');
    expect(result.ok).toBe(true);
    expect(result.cascadeDeciding).toEqual([]);
    expect(result.cascadeInformational).toHaveLength(1);
  });

  it('does not compare across at-rule contexts', () => {
    // The same selector and property, one inside a media query: moving the media
    // block is a change this harness deliberately does NOT reason about, so it
    // must not manufacture a finding for the rules inside it either.
    const sheet = '.a{color:red}@media print{.a{color:blue}}';
    expect(compareSheets(sheet, sheet).ok).toBe(true);
  });
});

// The CLI, in a real process. Same reasoning as db/portability.test.ts: the
// module can be perfect and `npm run css:parity` still exit 0 on every input,
// because the entry guard compares two path strings and one of them comes from
// however the caller happened to type the command.
describe('the css:parity command', () => {
  let dir;
  const run = (...args) =>
    execFileSync(process.execPath, [SCRIPT, ...args], { stdio: 'pipe', encoding: 'utf8' });

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'ufrm-parity-'));
    writeFileSync(path.join(dir, 'a.css'), '.a{color:red}.b{color:blue}');
    writeFileSync(path.join(dir, 'same.css'), '.a {\n  color: red;\n}\n.b {\n  color: blue;\n}\n');
    writeFileSync(path.join(dir, 'swapped.css'), '.b{color:blue}.a{color:red}');
  });

  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('exits 0 and says so when the two sheets are equivalent', () => {
    expect(run(path.join(dir, 'a.css'), path.join(dir, 'same.css'))).toContain('are equivalent');
  });

  it('exits non-zero when they are not', () => {
    expect(() => run(path.join(dir, 'a.css'), path.join(dir, 'swapped.css'))).toThrow();
  });

  it('refuses --save without a destination', () => {
    expect(() => run('--save')).toThrow();
  });
});
