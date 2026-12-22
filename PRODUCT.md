# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary: the delivery lead of a multi-vendor IT platform programme**, working from
a laptop or — about 60% of the time — a 3440px ultrawide monitor. They reach this
tool mid-programme, often shortly before a steering committee or a contract-renewal
conversation, to answer two questions that otherwise live across a spreadsheet
tangle: _do I need more or fewer people in a given month?_ and _what is this
portfolio worth, and how much of it is actually contracted?_

**Secondary: the delivery team.** Domain-literate but not tool-literate. Each
person is granted the pages they need, at view or edit: some edit estimates and
only read the team, some see only Delivery Monitor or only Project Planning.

Everyone signs in with a passkey; nobody gets any access by registering. A new
account is waiting for access and sees nothing until an administrator grants it a
page.

## Product Purpose

Reconcile **staffing**, **project demand** and **contract value** against one shared
month axis, and show where the three disagree.

Success is that the lead can answer both questions at a glance, from data they
maintain in the tool itself, without rebuilding a spreadsheet — and that the figures
they quote are the same figures the engine computed.

## Positioning

Three things a neighbouring resource planner or a spreadsheet could not truthfully
claim:

1. **Capacity, demand and contract share one month axis and one engine.** A gap is
   not a report; it is a derived cell that moves the moment either side changes.
2. **Per-quarter contracting, not per-project status.** A quarter present in a
   project's `woByQuarter` is contracted to that Work Order; absent means pipeline.
   A flat project-level status was removed from this model twice because it cannot
   express work that is contracted for one quarter and not the next.
3. **The money model is a specification, not an implementation detail.**
   `src/engine/cost.ts`'s header is the authority, and a refactor safety net
   (`npm run oracle:live`) exists to prove a change moved no euro.

## Operating Context

Two workspaces, one in the bar at a time. **Financials**: **Team**, one page with a view switch between the skill × month
supply-minus-demand heatmap and the editable weekly FTE roster (`/capacity` now
redirects to its roster view); project estimate cards with role × month grids and
live €; a packed-lane roadmap over the full horizon, cut where the contract stops;
a contract page where contracted + net pipeline must foot to a portfolio total; and
settings. **Planning**: **Delivery Monitor**, DevOps effort read against the
quotations: burn and headroom in man-days per project name, and a mapping of project
names to DevOps tags (its own planning — plan exports, a Gantt, quotation-to-plan
links — stays parked, because the better planner now exists, see below); **Project
Planning**; and settings.

Two of the cockpit pages are scoped by a quarter picker; the rest are full-horizon. That split is
real and the interface has never made it legible.

**Project Planning** (`/timelines`; the Timelines module in code) is a different
kind of surface: it is where the plan is _edited_, by several people at once, which
no other page is. It is the planner the Plans page was parked for: monday-style boards of
groups, items and sub-items, a table and an editable Gantt, dependencies, baselines
and per-user view state. It has its own route group, its own shell and its own
data, and it never loads the cockpit store. A board can be **linked to one or more
quotations**, and the burn of the work those quotations sold is read from the
Delivery Monitor engine, so the plan and the contract are judged against one number.

The roadmap and the project summary are also **generated deck output** — two canvas
renderers produce PNGs sized to drop onto the steering deck's 1280×720 stage, which
used to be drawn by hand each month. A deck slide is light whatever theme its author
is using; this is a settled rule with a recorded bug behind it.

## Capabilities and Constraints

- **Postgres** (Neon in production, embedded PGlite for tests and offline dev).
  The server serves the database over `/api/state`, so every browser shares one
  store and writers serialise on an advisory lock.
- **Auth0 owns identity; this app owns authorisation.** Passkey-only; a session
  that did not come from a passkey is refused even if Auth0 accepted it. Access is
  granted **per page**: each of the eight pages of the bar (Team, Quotations,
  Roadmap, Contracting, Financials settings, Delivery Monitor, Project Planning,
  Planning settings) holds `none`, `view` or `edit` per person, and `admin` holds
  edit everywhere plus the admin page. Roadmap has no edit; Planning settings has no
  view. Revocation is a separate column and bites on the next request, not the next
  login.
- **A Financials grant sends every Financials figure.** The Financials data is one
  document; view on any one of its pages puts all of it in the browser, and the grant
  decides what is shown and what may be saved, not what is sent. The admin page says
  so beside the grid, where the grant is made.
- **Delivery Monitor sends no money.** It reads its own feed: each project's quoted
  effort in man-days, its WO codes, the standard names and the Monitor's settings, with
  no rate, contract value or Team member. Its settings (tag rulings, the burn archive,
  the story-point factor) are saved change by change, not with the Financials data, so
  a Financials Import, Export or Reset no longer carries them.
- **The endpoint is the authority on permission, never the button.** A save is
  checked against the pages it changes: the server diffs the stored snapshot against
  the incoming one, names the page each change belongs to, and refuses the whole save
  (403) if any of them is only viewed. Hiding the control as well is presentation; if
  the two ever disagree, the endpoint decides.
- **FTE averages over months, never sums.** Restated in six places in the code.
- **"Not priced yet" is an em dash, never €0.**
- **Delivery Monitor data is imported, never edited.** An editor uploads the DevOps CSV
  (and, with planning on, the planning tool's HTML export) on the Delivery Monitor page; each import is a dated,
  append-only snapshot outside `/api/state`. The server rebuilds every payload from
  whitelisted fields and stores no people: owners, leads, Assigned To and emails are
  dropped. DevOps effort is attributable only to a project **name**, so tranches that
  share a name share one delivery group. Only User Stories count. DevOps Effort is
  **story points**; one global factor in Planning settings converts it to man-days
  before any figure is shown.
- **Project Planning is two pages, granted like the rest.** Project Planning (view or
  edit) and Planning settings (edit). **A user with only Planning pages never sees
  money**: they never receive the Financials document, the commercial strip and its
  endpoint need Project Planning view **and** a Financials page, and linking a
  quotation needs Project Planning edit and a Financials page.
- **Project Planning concurrency is field-level, not last-writer-wins.** Its data is
  row-level, outside the snapshot, so two people editing one plan do not overwrite
  each other. An edit is an operation carrying the value the client started from;
  it conflicts only if the server's value differs from both that and the new one,
  and a conflict is shown, never silently resolved. Each board has a revision
  counter, clients poll for changes, and an operation resent after a lost
  response is applied once.
- **Every dependency is strict or flexible on its own.** A link is Finish to
  start, Start to start, Finish to finish or Start to finish, with a lag in
  working days. A `flexible` link moves its successor only when the link is
  broken, and only as far as it takes to repair it, keeping its duration. A
  `strict` link shifts the successor by the same number of working days as its
  predecessor moved, keeping their spacing. A link with no setting of its own
  follows the board's default, and a board set to "Record only" moves nothing:
  it records links and flags violations. A cascade is one undoable step and is
  always reported in words, never only by bars moving.
- **A board's burn is the quotation's burn.** Quoted, planned, earned and burned
  man-days are four different numbers and are never merged or left unlabelled.
  "Not priced yet" is still an em dash.
- **Archived ≠ descoped.** Descoped was priced and cut, so its client estimate
  lands as a negative adjustment. Archived contributes nothing in either direction.
- **Privacy exception: Project Planning stores people's names, and work emails for the DevOps export.** Everything else in this
  product stores no people, and the Delivery Monitor importer drops owners, leads,
  Assigned To and emails on purpose. Project Planning cannot follow that rule, because
  **planning by owner is the whole workflow**: who owns this item, who is
  overloaded, whose work is late. A planner that cannot say who is a spreadsheet
  with bars. So `tl_person` holds a short name, an optional full name, an area, a
  role, whether they are staff or a vendor, a colour and an active flag. The
  exception is bounded, and each bound is enforced rather than promised:
  - **No email in anything a viewer receives.** `tl_person` has no email column, and
    `stripEmails` runs over every free-text field before it is stored. The one place
    an address is kept is `tl_person_email` (migration 0013): a person's work email,
    because the Azure DevOps export fills Assigned To with an address, not a name.
    Only Planning settings Edit (and admins) can read or change it, through its own
    endpoint; it never joins the workspace feed, a board, the change log or the
    activity view, so a Project Planning viewer cannot find one even in developer
    tools. The importer fills it from the planning tool's owner records, never
    overwrites one someone corrected, and never prints an address.
    The Weekly roster's CSV export (`/api/team/roster/export`) is its one other
    reader, under the same grant: it matches a Team member to a Project Planning
    person by name and fills the Email column only for a caller who holds
    Planning settings Edit. Everyone else gets the column blank, and the query
    that reads addresses is not run for them.
  - **Actors are not names.** The author of a change is stored as the Auth0 `sub`
    and resolved to a display name at read time. Delete the `app_user` and the
    history reads "Former user"; nothing was copied.
  - **Free text is length-capped** (names 255 characters, at most 50 tags per row),
    so the field cannot become a place to paste a directory.
  - **Real data is never committed.** The importer reads a file you hold and
    writes to your database; fixtures in the repository are invented ("Person A",
    "Harbour Intake"); `data/` and `research-local/` stay out of git.

  A person on a board is not a user of the app, and nothing links the two: a
  person row grants no access and a user row creates no person.

- **No figure from the rate card is quoted in the repository.** The committed demo
  seed's card is deliberately invented round hundreds; the real one exists only in
  the store, which is gitignored.
- Desktop only. 1280–1440 laptop, 1920 desktop, 3440 ultrawide (~60% of use). No
  tablet, no mobile target.
- **Undecided, deliberately:** an estimate has no lifecycle beyond `descoped`.
  "No Work Order this quarter" currently means all of _never sent_, _awaiting an
  answer_, _quoted and lost_, and _contracted earlier, tail not yet contracted_.
  A per-quarter annotation-only state is specified but not built.

## Brand Commitments

Accenture-side delivery tooling for a named client programme. No logo, no brand
assets and no marketing surface exist or are wanted — this is an internal
instrument.

**Voice is settled and binding**, and it is visible in the README, the commit
subjects and the error copy: plain declarative English, sentence case, claims rather
than labels, and an argument written down wherever a decision was non-obvious. Error
copy says what happened, whether the work is safe, and what to do. Nothing hedges.

## Evidence on Hand

- `src/state/seed.generated.json` — the committed demo dataset: 12 people,
  8 projects, 9 skill profiles, 2 SOWs, one quarter (Q3.26). **Scrubbed**: zero
  overlap with real names, and a deliberately invented rate card. Safe to serve and
  safe to screenshot. No project in it carries a `clientEstimate`, so the contract
  surfaces render €0 on the seed alone.
- `data/` (gitignored) holds the real dataset and real people's names. It must not
  reach a repository artefact, a mockup, or a CI log.
- `docs/Foundry_Value_Story.md` is marked internal and not for distribution; its
  client names, euro figures and vendor references are **not** product truth for
  design purposes and must not be reproduced.
- `npm run oracle:live` is a before/after report over the live dataset — the
  refactor safety net.

## Product Principles

1. **One month axis.** Everything the product knows is positioned on it; where two
   quantities disagree on the same month is the product's whole subject.
2. **The engine decides money; the view only renders it.** No display layer ever
   feeds the engine, and a visual change that moves a euro is a bug.
3. **Say what is true, including when it is bad news.** An unstaffed quarter, a
   failed save, a refused permission and a lost edit each get copy that states the
   situation and the remedy, rather than a spinner or a silence.
4. **A decision that was not obvious gets its argument written where the next
   person will look** — in the file it governs, not in a wiki.
5. **Shared data, honestly shared.** Two tabs cannot silently overwrite each other,
   and a tab that cannot reach the store refuses to continue on a private copy.

## Accessibility & Inclusion

WCAG AA on all semantic colour, in both themes, enforced by tests that parse the
stylesheets rather than by inspection. Keyboard reachability for every grid and
popover. `prefers-reduced-motion`, `prefers-reduced-transparency` and
`prefers-contrast` are all honoured today and must remain so. Colour is never the
only channel carrying a meaning.
