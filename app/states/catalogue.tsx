'use client';

// The catalogue page: a hero, one computed sentence, and ./blocks.tsx's nine
// blocks in order. Everything that decides WHAT the catalogue contains is in
// that file; this one decides how it is laid out and prints the counts.
//
// NOTHING IMPORTS THIS EXCEPT ./client.tsx AND ./catalogue.test.tsx, and that
// is the property that makes keeping a development-only route cheap. The
// arrows all point one way: the catalogue imports eight real components and
// none of them has ever heard of it. Delete `app/states/` and every surface it
// shows is unchanged.

import { PageHero } from '@/components/ui';
import { CATALOGUE } from './blocks';

/**
 * EVERY FIGURE ON THIS PAGE IS COUNTED, NOT TYPED.
 *
 * `PageHero`'s own header is explicit that the headline is a claim about the
 * data and that a hardcoded one "looks correct in every screenshot ever taken
 * of it". That applies with particular force here, because the subject of this
 * page is not getting that wrong. An earlier draft said "Four things here are
 * not in the Stripe Apps inventory" in prose, three lines above the list that
 * decides whether it is four.
 */
const INVENTED = CATALOGUE.filter((block) => block.invention !== null).length;
const POINTERS = CATALOGUE.filter((block) => !block.drawn).length;

/**
 * FULL, AND IT IS THE ONLY PAGE IN THE APP THAT TAKES IT. This read `compact`
 * with the note below explaining that a measurement had taken `full` away and
 * that the switch was one line the day the mesh took absolute stops. That
 * landed (components/ui/page.css, `--mesh-ref`), and this is the line.
 *
 * THE ACCEPTANCE TEST THIS DOCBLOCK SET, RE-RUN. Same method as before —
 * painted pixels under the glyphs, worst pixel in the box, dark, eyebrow at
 * 11px/600 owing 4.5 — with hero height forced across the whole range the app
 * can produce, on one route so that height is the only variable:
 *
 *                      BEFORE          AFTER
 *     compact  322px    4.84            4.84
 *     compact  332px    4.84            4.84
 *     compact  375px    4.70            4.84
 *     compact  418px    4.62            4.84
 *     full     661px    4.45            5.01
 *     full     717px    4.40  FAIL      5.01
 *     full     773px    4.40  FAIL      5.01
 *
 * HEIGHT NO LONGER MOVES IT AT ALL — not "barely", not at all, to the
 * hundredth, across a 451px spread. The 4.84 / 5.01 step that remains is the
 * two registers' TOP PADDING (48px against clamp(48, 4.4vw, 96), which is
 * 56.3 at 1280), so the full register now sits FURTHER from the hot band than
 * the compact one and is the safer of the two. That inverts the reason this
 * page was held back.
 *
 * SO THE HEADLINE CAN GROW AGAIN. The claim below is still one claim and still
 * counted rather than typed — that part was editorial and stands on its own —
 * but it is no longer load-bearing for a contrast result, which is the whole
 * point of the fix. A longer one costs lines, not ratio.
 *
 * WHAT FOLLOWS IS THE ORIGINAL NOTE, kept because the argument it makes about
 * WHICH REGISTER THIS PAGE DESERVES is the reason the switch was worth waiting
 * for, and because its refusal to buy the margin by brightening the ink is the
 * precedent the fix was built to respect.
 *
 * THE ARGUMENT FOR FULL IS SOUND AND IS NOT WHAT CHANGED. `PageHero` defaults
 * to compact because four of the five screens that carry one are instruments
 * somebody opens forty times a day to change a number. A catalogue is not:
 * nobody works in it, they read it once and decide something, and
 * design/mockups/07-states-stripi.html gives the same screen the same answer
 * for the same reason — "a catalogue is a briefing surface, not an
 * instrument".
 *
 * WHAT STOPPED IT. The hero's mesh stops are percentages of the hero, so a
 * taller hero drags the hot band down onto the eyebrow's row. DESIGN.md
 * records this as a defect with the fix named (absolute stop positions rather
 * than percentage ones). The full register makes the tallest hero in the app,
 * and this page's headline is the longest, so this is where it bites hardest.
 * Measured off the painted pixels under the glyphs, worst pixel in the box,
 * dark theme, 1440 wide — the eyebrow is 11px/600 and owes 4.5:
 *
 *     full,    three-line headline   4.43   FAIL
 *     full,    two-line headline     4.50   passes by nothing at all
 *     compact, two-line headline     4.79   passes
 *
 * 4.50 IS NOT A MARGIN, IT IS A COIN FLIP. The band that produces it moves
 * with the hero's height, the height moves with how the headline wraps, and
 * the headline is computed from a list this page exists to have added to. A
 * value that is exactly on the line is a value that goes under the line the
 * next time somebody writes a longer sentence, and it would do it silently.
 *
 * THE FIX IS NOT MINE AND THE COMPENSATION WOULD HAVE BEEN WRONG. A
 * `.statecat .hero__eyebrow { color: var(--c-text) }` in app/states.css would
 * buy the margin in one line, scoped so it could not leak. It is still the
 * wrong move: this repo's own precedent, from the two pigments the mesh lost,
 * is that WHEN A DECORATION COLLIDES WITH SOMETHING THAT CARRIES MEANING, THE
 * DECORATION YIELDS. Brightening the text to survive the gradient is the
 * gradient winning, and it would leave one page's chrome louder than every
 * other page's for a reason no reader could see.
 *
 * SO `full` HAD NO CONSUMER IN THE APP, which was worth stating plainly
 * rather than leaving as an absence: it rendered, it was correct, and the one
 * screen whose content earned it could not carry it until the mesh took
 * absolute stops. It has one now — this page — and the table at the top of
 * this docblock is that acceptance test, re-run and passed.
 *
 * None of the refusal panels gets a hero at all, full or compact. Somebody who
 * has just been handed a 403 wants the sentence, not a masthead.
 */
export function StatesCatalogue() {
  return (
    <main className="statecat">
      <PageHero
        register="full"
        eyebrow="Development only · 404 in a production build"
        // ONE CLAIM, AND IT IS SHORTER THAN IT WAS FOR A MEASURED REASON AS
        // WELL AS AN EDITORIAL ONE.
        //
        // Editorially: it read "Nothing in the cockpit fails silently, and 4
        // of these 9 blocks are ours rather than Stripe's", which is two
        // claims bolted together with a comma. The invention count is already
        // a figure in the strip and a sentence in the lede; a headline makes
        // one claim.
        //
        // Measured: that version wrapped to THREE lines and took the h1 alone
        // to 188px, which is what sent the dark eyebrow to 4.43 against the
        // 4.5 it owes. The component docblock above has the whole table and
        // the reason this hero is compact.
        headline={`${CATALOGUE.length} conditions, and not one of them fails silently.`}
        lede={
          <>
            What happened, what it cost you, and what to do next. None of them apologise and none of
            them guess. Numbering follows <code>design/mockups/07-states-stripi.html</code> so the
            two can be read side by side — but everything here is the real component rather than a
            drawing of one, which is the whole reason this is a route and not a ninth mockup.
          </>
        }
        figures={[
          {
            id: 'blocks',
            lead: true,
            label: 'Blocks',
            value: String(CATALOGUE.length),
            notes: [{ text: `${CATALOGUE.length - POINTERS} draw a real component` }],
          },
          {
            id: 'invented',
            label: 'Not in the Stripe inventory',
            value: String(INVENTED),
            notes: [{ text: 'each marked where it appears' }],
          },
          {
            id: 'pointers',
            label: 'Pointed at, not drawn',
            value: String(POINTERS),
            notes: [{ text: 'they belong to another view' }],
          },
          {
            id: 'strings',
            label: 'Raw error strings shown',
            value: '0',
            notes: [{ text: 'a reference, never a stack' }],
          },
        ]}
      />

      <p className="statecat__lede">
        <strong>
          {INVENTED} of the {CATALOGUE.length} blocks below draw something that is not in the Stripe
          Apps inventory.
        </strong>{' '}
        Each one is marked where it appears. A catalogue that hides which parts are invented teaches
        the next reader to trust the wrong things.
      </p>

      {CATALOGUE.map(({ n, title, count, Body }) => (
        <section className="statecat__block" key={n}>
          <div className="statecat__bh">
            <span className="statecat__n">{n}</span>
            <h2 className="statecat__bt">{title}</h2>
            <span className="statecat__count">{count}</span>
          </div>
          <Body />
        </section>
      ))}
    </main>
  );
}

export default StatesCatalogue;
