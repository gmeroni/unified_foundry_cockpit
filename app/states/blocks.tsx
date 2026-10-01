'use client';

// THE ENUMERATION. Nine blocks, as data, and the only module in this repo that
// knows how many states there are or which of them are inventions.
//
// WHY IT IS A FILE OF ITS OWN AND NOT THE TOP OF ./catalogue.tsx, which is
// where it started. Two reasons, and only one of them is the linter's:
//
//   * `react-refresh/only-export-components` refuses a module that exports
//     both a component and a constant, because Fast Refresh cannot tell which
//     to re-run. That is a real rule with a real failure behind it and the
//     repo enforces it.
//   * The better reason: ./catalogue.test.tsx asserts AGAINST this list rather
//     than restating it, so that a tenth state cannot ship with the page and
//     the test both green and the catalogue quietly one short. A list that is
//     the source of truth for a page AND for that page's test should be the
//     thing both of them import, not a detail inside one of them.
//
// `Body` IS A COMPONENT AND THIS FILE EXPORTS NONE. The bodies are fields on
// the objects below, never module-level exports, which is what keeps the rule
// above satisfied while the blocks stay next to the prose they are about.
//
// WHAT IS DRAWN AND WHAT IS ONLY POINTED AT. The numbering follows
// design/mockups/07-states-stripi.html so the two can be read side by side.
// Two of the nine are pointers rather than specimens and say so on screen:
// block 01 ships in src/views/Cockpit/UnstaffedQuarter.tsx and needs a real
// `CockpitModel` to draw, and block 02 belongs to the Capacity view.
// Fabricating either would be drawing a picture of somebody else's component,
// which is the exact failure this page exists to avoid.
//
// 'use client' because the specimens are client components and one of them,
// `RouteError`, takes a function prop that cannot cross the RSC boundary.
// ./client.tsx keeps the whole page off the server for a separate and
// measured reason; its header has that one.

import type { ReactNode } from 'react';
import { Invention, Specimen } from './specimen';
import { AccessRefused, AccessUnavailable } from '../access-refused';
import { RouteError } from '../route-error';
import NotFound from '../not-found';
import { BootFailed, BootPending } from '@/components/Boot';
import { Banner, Button, EmptyState } from '@/components/ui';

/** A throw that never happened, with no digest -- the client-render shape. */
const THROWN = Object.assign(new Error('specimen'), { digest: undefined });

export interface CatalogueBlock {
  /** Two digits, matching design/mockups/07-states-stripi.html's numbering. */
  readonly n: string;
  readonly title: string;
  /** What the mockup's rail calls the count: how many states, and their status. */
  readonly count: string;
  /**
   * What this block draws that is NOT in the Stripe Apps inventory, or `null`.
   *
   * The string is the thing itself -- "the empty state", "the loading
   * skeleton" -- and it is rendered into the page as well as read by the test,
   * so a label cannot exist in the data and be missing from the screen.
   */
  readonly invention: string | null;
  /**
   * Does this block render a real component, or only point at one?
   *
   * Two of the nine are pointers: block 01's state needs a live
   * `CockpitModel` and block 02 is the Capacity view's surface. Recorded as
   * data rather than left to the prose, because the hero prints the count and
   * a hero that states a number it did not compute is the exact failure
   * `PageHero`'s own header warns about.
   */
  readonly drawn: boolean;
  readonly Body: () => ReactNode;
}

export const CATALOGUE: readonly CatalogueBlock[] = [
  {
    n: '01',
    title: 'Unstaffed quarter',
    count: 'shipped · not drawn here',
    invention: null,
    drawn: false,
    Body: () => (
      <>
        <p className="statecat__p">
          The one explanatory state already shipping in this direction, and the only incident on
          this page that is fixed. A quarter can carry real demand and no roster at all, which used
          to paint every skill at the deepest step of the shortfall ramp: eighteen red cells for one
          missing input. The fix was subtraction — no hue, no ramp, no banner — and the gap column
          is an em dash at every row, because <code>0 − 14</code> is a claim the data does not
          support.
        </p>
        <p className="statecat__p">
          <strong>Not drawn here.</strong> It lives in{' '}
          <code>src/views/Cockpit/UnstaffedQuarter.tsx</code> and needs a real{' '}
          <code>CockpitModel</code> to render. A fabricated one would be a picture of a component
          rather than the component, which is the failure this page exists to avoid. Reach it at{' '}
          <code>/</code> on a quarter with no roster.
        </p>
      </>
    ),
  },
  {
    n: '02',
    title: 'Orphan allocations',
    count: 'engine ready · Capacity’s surface',
    invention: null,
    drawn: false,
    Body: () => (
      <>
        <p className="statecat__p">
          Weekly hours are stored per person per quarter and the roster is a separate list, so hours
          can outlive a roster entry — at which point headcount reads zero over real allocated time.
          Production showed this twice and both times it was investigated as data loss.{' '}
          <code>orphanAllocations()</code> is written and tested in the engine.
        </p>
        <p className="statecat__p">
          <strong>Not drawn here either.</strong> It is a caution banner above the roster in{' '}
          <code>src/views/Capacity</code>, which is another view’s surface. The generic shape it
          uses is block 09’s caution register, below.
        </p>
      </>
    ),
  },
  {
    n: '03',
    title: 'Save',
    count: '6 states · 1 drawn',
    invention: null,
    drawn: true,
    Body: () => (
      <>
        <p className="statecat__p">
          One of six, every time an edit leaves the field. Five of them are{' '}
          <code>src/components/SaveStatus.tsx</code>’s, which renders them as text in the nav rather
          than as banners, and the sixth — the 403 — is the one that now also gets a banner that
          stays. The toast is the only one that fades, because a save is a record and a refusal is a
          condition.
        </p>
        <Specimen caption="app/save-refusal.tsx. NO TRAILING ACTION, and that is the one deliberate absence on the page: there is no sign-in link (they are signed in), no retry (it will refuse again) and no dismiss (the condition has not stopped being true because the reader looked at it). Offering a button that cannot work is worse than offering nothing.">
          <Banner
            type="critical"
            title="Not allowed — your last edit was not saved"
            detail="This account is not allowed to save changes, so this edit is not stored. It is still on screen — do not reload, that would discard it. Ask an administrator for edit access."
          />
        </Specimen>
        <p className="statecat__p">
          The live component is <code>app/save-refusal.tsx</code>, mounted in{' '}
          <code>app/app-tree.tsx</code>. It renders <code>null</code> until a 403 has actually come
          back, so it cannot be drawn here by asking it nicely — the Banner above is the markup it
          produces. It clears on a successful save and nothing else, so an administrator granting
          the editor role while the tab is open makes it disappear on the next write; nothing polls.
        </p>
        <p className="statecat__p">
          <strong>What this is still only half of.</strong> The mockup’s read-only state has no
          editable cells at all — “a greyed-out grid of two hundred disabled inputs is a different,
          worse answer: it says ‘you may edit this later’, which is false.” Reaching that means
          threading a <code>canEdit</code> boolean from <code>app/(cockpit)/layout.tsx</code> down
          to every cell, which crosses six other surfaces. The endpoint is the authority either way:{' '}
          <code>PUT /api/state</code> answers 403 to a viewer whether or not a control is hidden.
        </p>
      </>
    ),
  },
  {
    n: '04',
    title: 'Route error and boot failure',
    count: '3 states',
    invention: null,
    drawn: true,
    Body: () => (
      <>
        <p className="statecat__p">
          None of the three prints the error text. The reference is the only thing support needs and
          the only thing safe to show — a stack trace on a client screen is a paragraph of nothing
          for the reader and a map for everybody else. The difference between them is the first
          sentence, and it is the only sentence the reader actually needs:{' '}
          <strong>is my data safe.</strong>
        </p>
        <Specimen caption="app/(cockpit)/*/error.tsx. In-shell: the nav is still mounted above it, so it does not claim the viewport. The one register that may say autosave is still running, because it is the only one that fires below StateProvider.">
          <RouteError error={THROWN} reset={() => {}} heading="Team Capacity" assureDataIsSafe />
        </Specimen>
        <Specimen caption="app/error.tsx. Full page: nothing survives above it. It promises nothing about edits, because two of its three subjects — the login refusals and app/not-found.tsx — never opened a store to have edits in.">
          <RouteError error={THROWN} reset={() => {}} heading="This page" fullPage />
        </Specimen>
        <Specimen caption="src/components/Boot.tsx. The store could not be read, so the app did not start rather than start on a per-browser copy of real client data. Deliberately terminal: there is no 'continue offline' and there must not be one.">
          <BootFailed reference="3F014BC" remedy="Run npm run push:live to load this deployment." />
        </Specimen>
      </>
    ),
  },
  {
    n: '05',
    title: 'Refused',
    count: '4 states · 3 drawn',
    invention: null,
    drawn: true,
    Body: () => (
      <>
        <p className="statecat__p">
          Four answers to “no”, and the thing that separates them is{' '}
          <strong>whose problem it is</strong>. Two are facts about the reader’s account and take no
          semantic rule at all; one is a decision somebody made and takes caution; one is a failure
          of the deployment and takes critical. A refusal that is nobody’s fault should not wear the
          mark reserved for “the thing you asked for did not happen”.
        </p>
        <Specimen caption="app/access-refused.tsx. Default register, no rule: signed in, in good standing, wrong role for this one page. It names the role the page wants and nothing about who holds it — the set of administrators is not a viewer's business.">
          <AccessRefused required="admin" />
        </Specimen>
        <Specimen caption="app/access-refused.tsx. Critical: the deployment could not decide at all. It does not say which system failed, because 'the tenant has no client secret' and 'the database refused the connection' are two sentences to an operator and one sentence to a stranger — and this page is reachable by both.">
          <AccessUnavailable />
        </Specimen>
        <Specimen caption="app/not-found.tsx. The default register, and deliberately so: nothing failed and nothing was refused, a URL simply does not name a page here. It lists the six by name, because a page that only says 'not found' turns a stale bookmark into a bug report.">
          <NotFound />
        </Specimen>
        <p className="statecat__p">
          The fourth is <code>app/no-access/page.tsx</code>, which is not drawn: it renders a
          visitor’s own Auth0 <code>sub</code>, and a fabricated identifier on a catalogue is the
          one string on these screens somebody might copy and act on.
        </p>
      </>
    ),
  },
  {
    n: '06',
    title: 'Empty',
    count: '3 drawn · proposed',
    invention: 'the empty state',
    drawn: true,
    Body: () => (
      <>
        <p className="statecat__p">
          Each one says why it is empty and what fills it; none of them apologises and none of them
          is a graphic. The rule that separates these from “no data”:{' '}
          <strong>name the filter or name the missing record.</strong> An empty state that only says
          “nothing here” turns a filter the reader set themselves into a bug report.
        </p>
        <Invention what="the empty state">
          There is no empty state anywhere in the Stripe Apps inventory. All three below are a
          proposal, not a specification. The component is{' '}
          <code>src/components/ui/EmptyState.tsx</code> and it is currently centred with an optional
          round icon, which is the consumer idiom this direction argues against — the declarations
          that would fix it are in this phase’s report rather than in that file, because it is
          another agent’s this week.
        </Invention>
        <div className="statecat__stack">
          <Specimen caption="Project Estimates, when the dataset holds no projects. The one that names a missing record rather than a filter, which is why it is the only one of the three with a filled control.">
            <EmptyState
              title="No projects yet"
              hint="Demand starts with a project. Add one and the skill estimate grid opens with it."
              action={<Button>Add a project</Button>}
            />
          </Specimen>
          <Specimen caption="The out-of-tolerance rail, when the quarter is clean. The one empty state that is good news, and it still does not celebrate.">
            <EmptyState
              title="Every skill is inside tolerance"
              hint="Nothing in Q3.26 breaks ±0.5 FTE, so this rail has nothing to carry. The heatmap still shows the figures."
            />
          </Specimen>
          <Specimen caption="Contract, when the fiscal-year filter excludes every Work Order. It names the year that does hold one, because a bare empty table reads as a missing record.">
            <EmptyState
              title="No Work Orders in FY27"
              hint="SOW-A1 and SOW-B2 both sit in FY26. Change the fiscal year to see them, or register a Work Order against FY27."
              action={<Button variant="secondary">Switch to FY26</Button>}
            />
          </Specimen>
        </div>
      </>
    ),
  },
  {
    n: '07',
    title: 'Loading',
    count: '1 state · proposed',
    invention: 'the loading skeleton',
    drawn: true,
    Body: () => (
      <>
        <p className="statecat__p">
          While the server reads the store, and again while the app chunk loads. Nothing pulses: a
          skeleton that animates is a spinner with extra steps, and{' '}
          <code>prefers-reduced-motion</code> would have to turn it off anyway — so the reduced
          design and the design are the same drawing.
        </p>
        <Invention what="the loading skeleton">
          The Stripe Apps inventory ships a Spinner and stops. There is no skeleton in it. This is a
          proposal, and it draws no chrome — unlike the mockup’s, which paints a nav, because here
          the nav does not exist yet: <code>app/providers.tsx</code> loads the whole tree with{' '}
          <code>ssr: false</code>, so a fake nav would be replaced by a real one a moment later,
          which is the jump a skeleton exists to prevent.
        </Invention>
        <Specimen
          soft
          caption="src/components/Boot.tsx. The bars are the final column count, which is the only property that makes this different from decoration: nothing jumps when the figures land. The live region says 'Loading the project store…' in words; the bars are aria-hidden."
        >
          <BootPending />
        </Specimen>
      </>
    ),
  },
  {
    n: '08',
    title: 'Confirm · destructive',
    count: '1 register',
    invention: 'the destructive register',
    drawn: true,
    Body: () => (
      <>
        <p className="statecat__p">
          Before any removal that changes a figure, and it names the figure it will change. A
          removal that changes nothing does not ask at all. The overlay is the only shadow in the
          product — depth is a keyline everywhere else, and the one place a surface genuinely floats
          above another is the one place a shadow earns itself.
        </p>
        <Invention what="the destructive register">
          There is no destructive colour in the marketing palette. This borrows the deficit ink,
          which already means “a loss”, and stays <strong>outlined, never filled</strong>, so it can
          never be read as the one indigo pill. <code>src/components/ui/ui.css</code> records the
          same thing beside the rule.
        </Invention>
        <Specimen caption="src/components/ui/ConfirmDialog.tsx uses these two. The destructive one is outlined; the one that keeps things as they are is the plain secondary, and it comes first in DOM order so that swapping emphasis never silently reorders the tab stops.">
          <div className="state-panel__cta" style={{ marginTop: 0 }}>
            <Button variant="secondary">Keep him on the roster</Button>
            <Button variant="destructive">Remove</Button>
          </div>
        </Specimen>
      </>
    ),
  },
  {
    n: '09',
    title: 'The four registers, and which one is ours',
    count: 'reference',
    invention: 'the success register',
    drawn: true,
    Body: () => (
      <>
        <p className="statecat__p">
          A Banner is a keyline card with a 3px semantic rule on its leading edge and no fill. That
          is the whole component, and it is why there is not one tinted alert box on this page.{' '}
          <strong>Colour is never the only channel here either:</strong> each register carries a
          coloured rule, a coloured title and a distinct first word, so desaturate the page and the
          four are still four.
        </p>
        <Invention what="the success register">
          Stripe Apps’ Banner has exactly three types — <code>default</code>, <code>caution</code>,{' '}
          <code>critical</code>. There is no success register. Ours exists because an import that
          rewrote the shared dataset has to say so and stay on screen, and a toast that fades is the
          wrong object for that. If this direction ships, it is the first thing to argue about.
        </Invention>
        <div className="statecat__stack" style={{ marginTop: 'var(--sp-4)' }}>
          <Banner
            title="Default"
            detail="Neutral rule. Something is true and you should know it. Q2.26 is closed, so its business days are read-only."
          />
          <Banner
            type="caution"
            title="Caution"
            detail="Nothing is broken and something needs a decision. Orphan allocations, offline, edit lost, a sign-in this deployment will not take."
          />
          <Banner
            type="critical"
            title="Critical"
            detail="The thing you asked for did not happen. Signed out, not allowed, route error, boot failure, the invalid rate card."
          />
          <Banner
            type="success"
            title="Success — an invention"
            detail="Not in the Stripe inventory. Here because an import that rewrote 84KB of shared data needs to say so and stay on screen."
          />
        </div>
      </>
    ),
  },
];

