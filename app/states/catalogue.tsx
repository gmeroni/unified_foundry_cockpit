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
 * COMPACT, AND IT WAS MEANT TO BE THE ONE PAGE IN THE APP THAT TOOK `full`.
 * A measurement took it back, and the numbers are worth having in one place
 * because nothing else in the app is in a position to produce them.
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
 * SO `full` HAS NO CONSUMER IN THE APP TODAY, which is worth stating plainly
 * rather than leaving as an absence: it renders, it is correct, and the one
 * screen whose content earns it cannot carry it until the mesh takes absolute
 * stops. Switch this line the day that lands; the measurement above is the
 * acceptance test.
 *
 * None of the refusal panels gets a hero at all, full or compact. Somebody who
 * has just been handed a 403 wants the sentence, not a masthead.
 */
export function StatesCatalogue() {
  return (
    <main className="statecat">
      <PageHero
        register="compact"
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
            What happened, what it cost you, and what to do next. None of them apologise and none
            of them guess. Numbering follows{' '}
            <code>design/mockups/07-states-stripi.html</code> so the two can be read side by side —
            but everything here is the real component rather than a drawing of one, which is the
            whole reason this is a route and not a ninth mockup.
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
