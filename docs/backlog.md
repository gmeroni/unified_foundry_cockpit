# Backlog — autonomous evolution

Each item is self-contained: problem, acceptance test, affected files. Work one item per branch, TDD, keep the full suite + typecheck + lint green, and ship a `migrations.ts` bump (+ migration test) for any change to `AppState`.

## Deferred from v1 (explicitly cut to stay lean)

- ~~**CSV / Excel export** — export the weekly grid, demand grid, and quarter financial summary. _Accept:_ a button produces a CSV whose totals match the on-screen totals. _Files:_ a new `src/lib/exportCsv.ts` + buttons in the relevant views.~~ **Done 2026-12-31:** CSV in #103 (Quotations grid and summary, Capacity weekly grid, Contract ledgers; `src/lib/exportCsv.ts`); Timelines Excel weekly Gantt in #114.
- ~~**What-if scenario compare** — duplicate a quarter's plan as a scenario and view side by side. _Accept:_ editing a scenario doesn't mutate the base; a diff view shows €/FTE deltas. _Files:_ `AppState` gains a `scenarios` slice (schema bump + migration); new `src/views/Scenarios/`.~~ **Built 2026-12-31, not as specified:** scenarios are shared rows outside the snapshot (`scenario`, migration 0022, no schema bump), not an `AppState` slice; compare runs the engine on both plans; Apply is a three-way merge through the live save, one undo step. Design: `docs/design/2026-12-scenarios.md`. Model in #134; migration, API, UI and e2e on the local branch `feat/scenario-store`, waiting for the go-ahead to push the migration.
- ~~**Print / PDF one-pager** — print stylesheet for Quarter Financials + Cross-Reference. _Accept:_ `@media print` renders a clean one-page summary. _Files:_ `src/styles/print.css`, a Print action.~~ **Done 2026-12-31:** #127. Contract and the Capacity gap view print as one A4-landscape page; `e2e/print.spec.ts` asserts it. Contract prints the hero and quarter ledger; the year ledger, funding and Work Order ledger are screen-only.
- **Per-project supply assignment** — split a resource's weekly % across projects so the cross-reference can say "Project X is short a Platform Engineer". _Accept:_ allocations carry an optional `projectId`; cross-reference can group by project. _Files:_ `Allocation` type (schema bump), Team Management grid, capacity engine.
- **Baseline/Flex split in the cross-reference** — show gap separately for Baseline vs Flex demand/supply. _Files:_ `capacity.ts` (new variant), Cross-Reference toggle.
- **Multi-engagement support** — manage more than one engagement file. _Files:_ persistence layer, a workspace switcher.
- ~~**Undo / redo** — history stack over store mutations. _Files:_ `src/state/history.ts`.~~ **Financials done 2026-12-31:** per-tab history of the store's snapshots, one step per action, `withHistory(label, fn)` for multi-action steps, cleared on remote adoption; buttons and Ctrl/Cmd+Z in the cockpit bar. Design: `docs/design/2026-12-undo-redo-financials.md`. Project Planning has its own (op-based).
- **Charts** — capacity trend and burn-vs-commitment over quarters. _Files:_ a small chart component (no heavy dep); Quarter Financials + Cross-Reference.

## CLOSED — the demo seed no longer carries real data (2026-09-11)

Kept rather than deleted, because the MECHANISM is still true and is the reason
any future leak would also be public: `src/state/store.ts` imports
`src/state/seed.generated.json` at module scope, so the seed is in a client
chunk, and `server/auth/gate.ts`'s `PUBLIC_PREFIXES` serves `/_next/static/`
with no session, no role and no `X-Robots-Tag`. Anything real that reaches the
seed is served to anyone at all.

- **Names — fixed 2026-09-10** (`948b382`, via `scripts/scrub-seed.mjs`).
  Resource names, project names, skill labels and SOW codes all went from
  12/7/9/2 overlap with the live dataset to **0**. Numerically inert, as
  predicted: no euro figure moved.
- **Rate card — fixed 2026-09-11.** `db/seed.sql`'s `rate_config` is now
  `400 / 800 / 500 / 1100 / 380 / 900`, every value a round hundred so it reads
  as illustrative. It was `420 / 833 / 520 / 1120 / 395 / 840`.

  Two corrections to what this item used to claim. **It was six real values, not
  four:** `check:seed` tests for equality, so the `newFlex` pair at 395/840
  against a live 394/841 counted as clean — a rounding, not a scrub, and legible
  as the real rate to anyone who read it. All six were replaced. **And it does
  NOT move `data/oracle-baseline.txt`:** `scripts/oracle-live.mjs` builds that
  from `data/cockpit-state.json`, the live store, which the seed does not touch.
  What moved was the suite's seed-pinned euro assertions —
  `src/state/seed.test.ts`, `src/engine/oracle.test.ts`,
  `src/state/migrations.test.ts` — 11 assertions in 3 files.

  Each new figure was re-derived as MD × rate rather than copied from the new
  output, and the invariant was checked explicitly: every project bills at
  exactly one new tier rate (800 or 500), the portfolio totals reconcile to the
  cent, and `pooledMD`, `baselineMD`, `baselineFraction` and every
  supply/demand/gap pin are bit-identical. A rate change must move money and
  nothing else.

  _Accept (met):_ `npm run check:seed` exits 0 — "0 real values in the seed or
  the built chunks. Safe to serve." `db/seedDisclosure.test.ts`'s ratchet is
  lowered to 0 on every row.

- **The `migrateV8toV9` literals — fixed 2026-09-14.** The backfill reads the
  snapshot's own legacy flex pair instead of writing `395` / `840`, so the last
  real commercial figures in a file that ships in a client chunk are gone.

  **The risk recorded here was backwards, and that is worth keeping.** This item
  argued the literals had to stay because `migrateV8toV9` repairs real v8
  snapshots, so changing the constants "would silently rewrite live rate data — a
  correctness risk worse than the disclosure". True of changing them to a
  DIFFERENT literal. Reading the card is the opposite: `feb6f40` introduced the
  rate cutoff, this migration and schema v9 in one commit, so a v8 snapshot
  predates the cutoff, held ONE flex pair, and billed every flex cell at it.
  Carrying that pair forward is the IDENTITY — the migrated snapshot prices what
  it priced at v8.

  It was the LITERAL that rewrote rate data. Any post-cutoff project in an
  imported v8 snapshot repriced to that fixed pair — figures its owner never set,
  and a rounding of the live one at that. And a v8 card with no `flexSimpleRate` at
  all used to import clean, because the missing field it would have been derived
  from was filled with a constant; it is now rejected naming both fields.

  _Accept (met):_ `src/state/migrations.test.ts` pins the backfill against a card
  of `777` / `999` — on no card anywhere, so the assertion can only pass by the
  migration having read the snapshot. Both that test and the malformed-card one
  fail against the previous code.

- **The `RateConfig` doc comments — fixed 2026-09-14.** `src/domain/types.ts`
  annotated every field with its figure. The block now quotes none, and carries a
  header saying so, on the grounds `src/engine/cost.ts` already refuses the
  threshold: each field is DATA, editable in Data & Settings and different in
  every environment, so a number there documents nothing and costs something. The
  baseline rate named three times in `ProjectEstimateGrid`'s comments, and the
  fixed pair named in `migrateV8toV9`'s, went with it.

  Never a live exposure, and worth being precise about why rather than claiming a
  save: comments and types are erased at build, so `check:seed`'s chunk grep was
  right not to flag them, and the repository is private. The served chunk was the
  blocker. This is hygiene.

- **Residual, deliberate: this document.** The rate-card entry above writes out
  the previous card in full, and it is the most complete copy left in the repo.
  Kept, because an audit trail for a scrub is not worth much if it cannot say
  what was replaced, and nothing depends on it — `check:seed` compares against
  the gitignored live store, not against anything written here. Delete the
  figures from it if this repository ever stops being private.

- **An admin can be socially engineered by an unverified email — mitigated, not
  closed.** Registration is open, `email_verified` is neither requested nor
  stored, and `ensureAppUser` refreshes `email` on every request. The panel used
  to make the address the row's primary label; it now shows the `sub` as the
  label and the address marked "self-asserted, unverified", so the one human
  decision the design depends on is no longer fed an attacker-chosen string in
  the position reserved for identity. _Residual:_ an admin can still be handed a
  `sub` out of band by the wrong person. _Full fix:_ persist `email_verified`
  (migration 0005 — 0003 is used twice and 0004 is taken, and all of them are
  applied to production, so do NOT edit any of them)
  and render verified addresses differently, or require email verification on
  the Auth0 connection.

  _Done 2026-12-31 (migration 0020):_ `app_user.email_verified` stores the
  session's `email_verified` claim beside the address it describes, and the
  panel labels an address "verified by sign-in provider" or "self-asserted,
  unverified". Still display evidence only; the `sub` stays the identity, and
  the out-of-band residual above is unchanged. Requiring verification on the
  Auth0 connection remains a tenant decision.

## Blocked on the Auth0 tenant, not on code (Phase 6, 2026-09-10)

Three things Phase 6 built or needs that **cannot be finished from this
repository**. Each is a tenant or platform setting; each has a measured reason
rather than a guess.

- **A Management API client-grant.** `DELETE` in the admin panel answers `503`
  and changes nothing, because the client the Vercel integration provisioned is
  a regular web application with no grant for `https://<AUTH0_DOMAIN>/api/v2/`.
  Measured: a client-credentials token request for that audience answers
  `403 access_denied — ... You need to create a "client-grant" associated to
this API.` _Fix:_ create a **machine-to-machine** application in the Auth0
  dashboard, authorise it for the Management API with `delete:users`, and set
  `AUTH0_MANAGEMENT_CLIENT_ID` / `AUTH0_MANAGEMENT_CLIENT_SECRET`.
  `server/auth/management.ts` is written and tested against a stubbed transport
  and works the moment the grant exists. _Do not_ make this the login client:
  the credential that signs users in must not also be able to delete them.
  _Accept:_ `deleteAuth0User` returns `{ ok: true, outcome: 'deleted' }`
  against the real tenant, and the row goes with it.

- **Passkey-only at the tenant.** The app refuses a session whose `amr` carries
  `pwd` (`server/auth/passkey.ts`), which is the half of the rule that lives in
  git. The other half — the tenant having **no password connection** — is a
  dashboard setting, and it is the half that stops an account being
  password-guessable in the first place. It could not be applied here for the
  same reason as above: no Management API grant, and the `auth0` CLI is not
  installed on this machine. _Accept:_ `auth0 apps show <client-id>` lists no
  `Username-Password-Authentication` connection, and a sign-in attempt offers
  only a passkey.

- ~~**`amr` has never been observed from this tenant.**~~ **Its accept criterion is met
  (2026-10-06), and the reason it gave for being blocked was wrong.** It said no passkey user
  could be created without a Management API grant; passkeys are enabled from the DASHBOARD and
  need no grant at all. Two accounts have now been admitted, and the evidence was already in
  the database: `currentAccess` refuses a non-passkey session BEFORE it reaches
  `ensureAppUser`, so every `app_user.last_seen_at` stamp is a request that passed the check —
  the column is an admit log. `npm run role list` shows `auth0|6aa2e08…` stamped
  2026-10-02T15:38:58Z, three weeks after `d7297ed` shipped the gate.

  **What is still open is narrower than the old entry:** nobody has read the literal `amr`
  ARRAY, so `phr`, `swk` and `hwk` remain individually unconfirmed. _Accept:_ one deliberate
  password sign-in against a deployment, then `vercel logs` — `describePasskeyRefusal` writes
  the actual value to the server log. **Do not "fix" it by widening to any non-empty `amr`** —
  `["pwd"]` is a non-empty `amr`, and we now know it is a value these tenants really send.

## Vercel settings — mostly done, two left

Not code, and not something to do without deciding to. Listed so the deploy
step is a checklist rather than a debugging session.

- ~~**Add `APP_BASE_URL`** to Production, Preview and Development.~~ Production has had it
  since 2026-09-14. Preview got it on 2026-10-02, scoped to one branch:
  `vercel env add APP_BASE_URL preview <branch>`, set to the STABLE branch alias
  (`…-git-<branch-slug>-<org>.vercel.app`), which follows the newest deployment so it only has
  to be added to Auth0 once. **Development may still lack it**, and the app refuses every
  request without it — deliberately (`server/auth/auth0.ts` says why it is required rather
  than inferred from a request header).

  **A preview login only completes from the origin `APP_BASE_URL` names.** Start on a
  per-deployment URL — or the dashboard's Visit button — and the transaction cookie is set on
  one host while the callback lands on another, which surfaces as "The state parameter is
  invalid" and looks like a cookie bug.

- **Add `COCKPIT_BOOTSTRAP_SUB`** naming the Auth0 `sub` that should be the first
  administrator — **for a FRESH environment only.** It is unset on this deployment and does
  not need setting: two administrators already exist in the store, and `npm run role set` is
  the break-glass for the case it covers. It is applied at ROW CREATION only, so setting it
  after somebody has signed in does nothing. The `sub` is visible to its owner on
  `/no-access` after their first sign-in, or via `npm run role list`.

  **A `sub` is per TENANT.** Preview and Production share one database but use different Auth0
  tenants, so the same person has two `sub`s and two rows, and an administrator in one is
  `pending` in the other.

- **Remove `AUTH_PASSWORD_HASH` and `AUTH_SECRET`** from all three
  environments. The code that read them is deleted, so they are a live
  credential with no consumer. _Repo side verified clean (2026-09-25):_ neither
  name is read anywhere in `server/`, `e2e/`, `.env.example`, the Playwright
  configs or CI — every surviving mention is a past-tense removal note. **The Vercel half CAN
  be checked from here, and it is still outstanding:** `npx vercel env ls preview` on
  2026-10-06 lists both, type Secret, created 24 days ago. Two live credentials with no
  consumer. `vercel env rm` takes them.

## Surfaced by the per-quarter capacity roster

- **FIXED 2026-09-25 — `QuarterPicker`'s popover had no keyboard support of its
  own.** Every line of the acceptance below is now met in
  `src/components/QuarterPicker.tsx`: the menu carries `aria-activedescendant`
  (`:210`) driven by an `activeIndex` read straight off what is rendered
  (`:63`), `onMenuKeyDown` (`:211`) handles ArrowDown/ArrowUp/Home/End (`:150`
  onward) with clamping, and the trigger's own `onKeyDown` (`:181`) opens the
  popover on an arrow key rather than letting it scroll the page. The original
  item, for the record — it is a
  `role="listbox"` with `role="option"` buttons, but nothing sets
  `aria-activedescendant` and nothing handles arrow keys, so the only way to
  reach an option today is Tab — once per quarter, in a list that can span
  several years. Quarter-switching just became the primary action on
  `/capacity`, so this is now the main keyboard path on that view, not a
  corner case. _Accept:_ with the popover open, ArrowDown/ArrowUp move
  `aria-activedescendant` between options, Home/End jump to the first/last,
  Enter or Space chooses the highlighted option, and Tab moves focus off the
  trigger in one step rather than stopping once per option. _Files:_
  `src/components/QuarterPicker.tsx` (the `role="listbox"` menu at `:106` and
  its `role="option"` buttons).
- **FIXED 2026-09-11 — the Cockpit could open on a demand-bearing but unstaffed
  quarter.** `defaultQuarter` picked the initial `selectedQuarter` from
  `orderedQuarters(estimateMonths)` — every quarter carrying _demand_, with no
  regard for whether it had a roster at all. A quarter can hold real project
  demand and zero `resourceQuarters` rows, and the Cockpit rendered straight
  onto its gap heatmap: every skill × month cell reading 0 supply against real
  demand, an all-red hero on first paint for a quarter nobody had staffed.

  The product decision this was waiting on: **prefer a staffed quarter.**
  `defaultQuarter` now takes `staffedQuarters` and applies its existing rule
  (current quarter, else nearest data quarter on-or-before, else the first) to
  the INTERSECTION of demand-bearing and staffed quarters, falling back to
  demand alone when nothing is staffed anywhere — a fresh engagement estimated
  before anyone is assigned, where an all-red heatmap is the honest answer.
  _Files:_ `src/engine/time.ts`, `src/state/quarter.tsx`. Six cases in
  `src/engine/time.test.ts`, including the one that bites (current quarter has
  demand but no roster → picks the staffed one instead) and the two that must
  not regress (both → current; neither → demand-only).

  _Built since:_ the "not staffed yet" panel replacing the heatmap.
  `src/features/team/gap/UnstaffedQuarter.tsx` renders whenever the selected
  quarter has demand and no roster: supply and gap are em dashes, no shortfall
  ramp, and the action copies the last staffed roster forward. Pinned in
  `src/features/team/gap/cockpitModel.test.ts` (`model.unstaffed`).

## Surfaced by making quotations findable (2026-09-15)

The Quotations page now groups the selected quarter's cards into
Contracted / Pipeline / Descoped and lists everything staffed in OTHER quarters
at the foot of the page, searchable across all of them. That closed the reported
problem -- an estimate written for Q3.26 was not merely far down a list, it was
absent from every other quarter's page, counted in the header and reachable
only by guessing at the quarter picker. Two things it deliberately did not do.

- **An estimate has no lifecycle beyond `descoped`.** "No Work Order for this
  quarter" currently means all four of _never sent to the client_, _sent and
  awaiting an answer_, _quoted and lost_, and _contracted earlier, tail not yet
  contracted_. Grouping cannot separate those; only a stored field can.
  _The argument any proposal must answer first:_ a project-level status enum has
  been removed from this model TWICE -- `migrateV1toV2` deleted `priced` +
  `status` (`src/state/migrations.ts:23-48`) and `migrateV3toV4` deleted the
  replacement `pricing` + `sowCode` (`:65-116`) -- because one project-level
  status cannot express per-quarter contracting, which `woByQuarter` can. So a
  flat enum is a regression to the v3 model unless it is explicitly ANNOTATION
  ONLY: never read by `computeCost` or `demandBySkillMonth`, or it moves money.
  _Accept:_ setting the new state changes no figure anywhere; `npm run
oracle:live` is byte-identical before and after a project is marked.
  _Files:_ `src/domain/types.ts`, a `migrateV10toV11` + test and the
  `CURRENT_SCHEMA_VERSION` bump in `src/domain/schemaVersion.ts`,
  `src/state/validation.ts`, `db/wire.ts`, both directions of `db/snapshot.ts`,
  a forward-only `db/migrations/0005_*.sql` (0003 is used twice and 0004 is
  taken, and all are applied to production -- do NOT edit any), `db/seed.sql` +
  `npm run gen:seed`, and a control in `ProjectAttributeBar.tsx`.

- **CLOSED -- there is an archive now (`Project.archived`, schema v11).** The
  item argued that `removeProject` was the only way off the page and that
  `descoped` was not the soft alternative, because descoped is a COMMERCIAL
  state whose client estimate becomes a negative pipeline adjustment -- so
  parking a stale estimate there does not zero it, it SUBTRACTS it. That
  reasoning held and is now written into `src/domain/types.ts`'s `archived` doc
  and `db/migrations/0004_project_archived.sql`'s header.

  Archived is excluded from `computeCost` (`classifyCells` AND the descoped
  phase, so a project that is both subtracts nothing), `demandBySkillMonth`,
  `deriveOfficialContract`, both Contract panels, and the global
  `estimateMonths` union. It is a shelf at the foot of Quotations,
  collapsed by default, searchable, with Unarchive on the collapsed row.

  _Accept (met):_ the oracle and every seed-pinned euro is unchanged -- nothing
  in the seed is archived, and the flag is inert at `false`, so
  `src/engine/oracle.test.ts` and the 58 e2e assertions passed untouched.

  **One caveat the item did not anticipate, and it is not "changes no euro".**
  Archiving DOES move another project's money in one case, and correctly:
  `assignTiers` walks projects in `order` accumulating against the baseline
  budget, so withdrawing a project returns its man-days to the pool and a later
  project can flip flex -> baseline. Pinned in `src/engine/cost.test.ts`. It is
  unobservable on the live dataset only because the budget has never been
  crossed (`src/engine/cost.ts`'s measured-status block); it is observable on
  the seed, where the cutoff lands at project five of eight.

- **The remaining half: a per-quarter annotation is still unbuilt.** The item
  above this one -- a state that distinguishes "estimated, no WO yet" from
  "quoted and lost" -- is untouched by the archive, and its argument (a flat
  project-level enum is a regression to the v3 model; it must be ANNOTATION
  ONLY) still stands. `archived` is deliberately not that: it is one boolean
  meaning "not in the plan", read by the engine on purpose.

## Open, from the 2026-09-11 production incident

- **FIXED — an orphan allocation is now INVISIBLE, and that was the cost of fixing the
  contradiction.** _Resolution:_ `OrphanBanner` renders on the Team page above
  both views (it was roster-only, so the landing gap view opened on "Nobody is
  staffed in Q3.26" beside the cells that staffed it), and its action opens the
  roster view on the broken quarter. `src/features/team/team.test.tsx` plants
  the incident shape (cells in Q3.26, membership only in Q4.26) and asserts the
  warning on both views. The original argument follows. `supplyBySkillMonth` used to count a cell whose (resource,
  quarter) had no membership row, deliberately —
  `src/engine/capacity.test.ts` argued it in three numbered points, the
  strongest being that a filter "would make a broken payload LOOK fine". It now
  filters, because the alternative turned out to be worse in the one case it was
  designed for: production showed "Headcount 0" over 11.75 FTE of supply, and
  that was read as data loss and investigated as data loss, twice, before anyone
  looked at `resource_quarter`.

  So the page is self-consistent again, and the old comment's warning is now
  live: a corrupt payload produces a quietly-wrong zero instead of a visible
  contradiction. `orphanAllocations(state)` in `src/engine/capacity.ts` exists
  so the condition has a name and is cheap to ask for, and the store guard
  (`StaleSchemaError`) stops the app from producing one. Nothing SURFACES it.
  _Accept:_ pick one — the Capacity view renders a warning when
  `orphanAllocations` is non-empty, or both. A test proves the warning appears on the exact shape from this
  incident (cells in Q3.26, membership only in Q4.26). _Files:_
  `src/engine/capacity.ts` (the helper is written and tested),
  `src/features/team/roster/index.tsx`.

- **Nothing re-runs a migration's backfill if a client overwrites it.**
  `0003_resource_quarter` applied cleanly on 2026-09-10 and its 31 rows were
  gone within the day, because `writeSnapshot` clears `CLEAR_ORDER` and
  re-inserts from whatever `AppState` it is handed — and a browser tab open
  since before the migration handed it a v9 snapshot with no such field. The
  store sat at `schema_version` 9 with an empty roster table and 320 orphaned
  cells until it was repaired by hand on 2026-09-11.

  `StaleSchemaError` (db/store.ts) closes the hole going forward: a write whose
  `schemaVersion` is below the store's is refused with 409, which sends the
  client down the refetch-and-adopt path it already has. What does not exist is
  any check that a migration's EFFECT survived. _Accept:_ a post-migration
  assertion, or a periodic integrity check, that fails when a table a migration
  populated has been emptied. _Files:_ `db/store.ts`, `db/pg.ts` (which is where the migration runner lives).

  _Done 2026-12-31:_ `db/integrity.ts` states one invariant per populating
  migration (0003 roster, 0009 `delivery_config`, 0011 `tl_workspace`), checked
  when the store opens and after every committed snapshot write; a broken one
  logs an `[integrity]` error line. It reports and does not repair or refuse.
  _Residual:_ nothing alerts on that line; a log drain or alert rule is the
  platform half.

## Surfaced by the Roadmap view (2026-09-24)

- **The four-state legend now has a visible consumer, and still no field.** The
  Op SteerCo deck's delivery-roadmap slide colours every bar SPECULATIVE /
  QUOTED / APPROVED / IN PROGRESS. `/roadmap` reproduces the shape of that slide
  from `woByQuarter` and can therefore say only _contracted_ or _pipeline_ —
  which is the same gap the 2026-09-15 item above describes ("an estimate has no
  lifecycle beyond `descoped`"), except that it is now a legend a person can look
  at and find two keys short. That item's argument is unchanged and still
  binding: a flat project-level enum is a regression to the v3 model, so the new
  state must be PER QUARTER and ANNOTATION ONLY, read by no engine path.
  _Accept, additionally:_ `/roadmap`'s legend gains the two keys and
  `npm run oracle:live` is byte-identical before and after a quarter is marked.
  _Files:_ as listed there, plus `src/features/roadmap/roadmapModel.ts`'s
  `SegmentKind` and its legend in `src/features/roadmap/index.tsx`.

- **The page cannot draw the deck's standing-team rows, and nothing says so.**
  Slide 8 mixes projects with standing roles. In this model a person is a
  `Resource` with `Allocation`s and an `area`; only projects have an
  `estimateMonths` horizon, so the roadmap can only ever draw the project half.
  Whether the baseline team belongs on the same axis is a product question, not
  a missing function. _Surface it before building anything._

## The loop

1. Pick the top item. Branch.
2. Write the failing test (engine/state first, then view).
3. Implement minimally; `npm test && npm run typecheck && npm run lint` green.
4. For UI, screenshot via the preview MCP and check against the acceptance note.
5. Verify before claiming done; request a code review; commit; open a PR.
6. Surface to the user any ambiguous product decision — don't invent scope.

## From the Stripi redesign (docs/history/2026-10-stripi-redesign.md, retired 2026-10-06)

Carried deliberately. Each is a real thing somebody should do, not a worry.

- ~~**No `--fill-*` tier in the app.**~~ DONE in PR #100: `--fill-deficit/surplus/warn` and `--fill-surplus-on-brand`, worn by meters, sparks, banner/toast rules and the roadmap cut rule, held to 3:1 by `fillContrast.node.test.ts`. The heat ramp stays on the inks on purpose (DESIGN.md).
- ~~**Roadmap has no hatch.**~~ Stale: `.rm-seg--pipeline` and `.rm-cov__p` already wear `--c-hatch`; `unpriced` and `gap` are a dotted run in the DOM and in `roadmapImage.ts` alike, by design (DESIGN.md, "Colour is never the only channel").
- **Inline editors have no resting boundary (1.4.11).** The rendered hand-rolled inputs moved to
  `--c-border-strong` (accessibility audit A-05). What is left are quiet-until-hover editors (roster
  names, People cells, Demand estimate input); drawing a resting edge changes the grids' look, so it
  is a design decision. See `docs/audits/2026-12-accessibility-audit.md` A-07.
- ~~**26 call sites still say `variant="subtle"` / `"danger"`.**~~ DONE: six remained, all renamed, alias table deleted (PR #101).
- ~~**`/admin` is a fourth page width.**~~ Stale: `/admin` renders inside `ShellFrame` and takes `.shell__content` like every page; `app/states.css` records it. No `72rem` remains in the tree.
- ~~**`.heat-cell__sd-tag` is improved, not solved.**~~ Stale: the selector went with the div-grid heatmap, which is now a table; no `sd-tag` exists in `src/`.
- **`.ui-banner`, `Field`/`SearchField` and `.layout` have few consumers.** `.layout` got its
  first in the Cockpit and was broken on contact, which is what an unexercised branch does.

And two things deliberately NOT done, recorded so they are not rediscovered as bugs:

- **The deck's form components are written twice** — `06-data-stripi`'s style block duplicates
  `08-system-stripi`'s. Not reconciled: the app is the destination and `src/components/ui/`
  supersedes both.
- **`03-estimates-cohere` is excluded from the contrast sweep.** It is the losing bake-off
  candidate, kept as dated evidence, and its six failures come from Cohere's own published
  tokens. Check it by name if you need it.

### Seven real client project names stay in the Roadmap comments — DECIDED, keep them

`roadmapModel.ts`, `RoadmapRow.tsx` and `index.tsx` explain the name-stem heuristic by naming
the live initiatives it exists for, which is what makes the heuristic reviewable. The minifier
strips comments, so `check:seed` is right that they are not a chunk leak. The eighth
occurrence was different in kind — a rendered `title` tooltip, which DID ship in a public
chunk — and it is fixed in `72967b4`. The user decided on 2026-10-02 to keep the comments. Do
not re-raise this as a finding and do not "tidy" them.

## Timelines follow-ups (2026-12-18)

Timelines v1 shipped without these on purpose. Each is a decision to defer, not a
gap nobody noticed. F1 to F12 come from the build plan; the rest were found while
building it.

### Planned

- **F1 — The Delivery page reads Timelines boards as its plans.** After plans-v2 is
  settled, board links replace `plan_link`, and plan-export storage retires. The plan-export
  parser and the Delivery page's Timeline and Links views are already gone (W2b).
  `src/features/timelines/engine/commercial.ts` adopts `toManDays` and the burn archive. All
  burn coupling is in that one adapter, so this is the only file whose maths moves.
- ~~**F2 — XLSX export with a weekly Gantt grid.**~~ **Done 2026-12-31:** #114.
- **F3 — In-app Excel and CSV import wizard.** The production import is a one-off CLI
  (`docs/timelines/import-runbook.md`). A second team arriving with a spreadsheet
  needs a screen.
- **F4 — Typed custom columns.**
- **F5 — Comments and mentions.**
- ~~**F6 — Presence.**~~ Done by RQ-0022 (2026-12-24): initials of everyone else on a
  plan in the toolbar, an initials badge on the task they have selected, and live sync
  (about 1 s) while two or more tabs share a plan; alone, the 15 s poll is unchanged.
  `TL_LIVE_SYNC=off` is the brake if Hobby function memory runs high. Field-level
  presence and WebSockets (Postgres LISTEN/NOTIFY, which Neon's pooled endpoint
  refuses) are not built.
- **F7 — Azure DevOps sync.** Needs a decision first: it would bring emails in, and
  the privacy exception in PRODUCT.md says there are none.
- **F8 — Holiday calendar.** Working days are a weekday mask per board today.
- **F9 — Cross-board dependencies.**
- **F10 — Map a group to a quotation and a quarter (Work Order).** A link is
  board-level in v1, so a board that spans two Work Orders reports one burn.
- **F11 — € burn using rate tiers.** Burn is in man-days. Euros need the tiered rate
  card the cockpit already owns.
- **F12 — Saved shared views and group-by.** View state is per user, in the browser.

### Found while building

- ~~**The op queue is not persisted across reloads.**~~ **Done 2026-12-31:** #123. Unsent
  batches go to IndexedDB (`ufrm:timelines-queue`, keyed by board and `opId`, scoped to the
  signed-in person) and are replayed once on load; Web Locks stop two tabs sending the same
  batch. `src/features/timelines/state/persistQueue.ts`.
- **Activity coalescing is client-side only.** The server does not coalesce: it keeps one change per
  field per op, and the UI must merge runs of the same actor and row for display.
  Anything reading `tl_change` directly sees the raw volume. _Fix:_ coalesce in the
  `activity` endpoint if a second consumer appears.
- **Undoing a create can erase an edit that lands in the last seconds.** The undo
  of "Add row" is checked against the row's after image before it is sent
  (`undoCheck.ts`), but a colleague's edit that reaches the server after this
  tab's last poll is not caught there, and the server checks a `row.delete`
  against `baseRev`, which for an undo is current. Field edits and moves have no
  such gap (the server's `{from, to}` merge conflicts them). _Fix:_ an optional
  expected `updatedRev` per row on `row.delete`, refused when the row moved past
  it. That is a wire and applier change in `db/timelinesOps.ts`.
  (docs/design/2026-12-undo-redo-timelines.md)
- **The critical path is date-anchored.** A gap between linked rows counts as slack
  and unlinked rows are never critical, so it shows what the dates imply rather than
  what the logic implies. A plain critical-path-method pass (durations and links
  only, ignoring the placed dates) is the alternative, and the two answer different
  questions. Offer it as a switch if a lead asks.
- **XLSX export** is F2. **In-app import wizard** is F3. They are repeated here
  because the first thing a user asks is whether they exist.
- **Smaller gaps left in the v1 surfaces.** None blocks a planner's day; each was
  judged and left:
  - screens for deleted items (trash) and for workspace settings beyond time zone,
    DevOps base URL and budget groups;
  - pruning people a board no longer references from the client's known-person set;
  - the DevOps column is empty until a cockpit reader opens the commercial panel.

  Shipped 2026-12-31: bulk Add tag (adds, keeps each row's tags), row hover in both
  panes, Change colour on a group's row menu, the co-owner picker hides the owner,
  focus after a permission downgrade, toasts held while the item drawer is open.
  "Retry now" on the save pill was already there (error state).

## Access guide

- **Reshoot the access guide.** The screenshots behind `docs/access-guide/` show the role model from before page access (migration 0012), so the guide is out of date, and neither the screenshots nor the docx are committed. _Accept:_ `node docs/access-guide/capture-auth0.mjs <email>` then `npm run guide:build` produces a guide whose sign-up, passkey and awaiting-approval screens match the tenant today, and whose approval step names page access (None, View, Edit). _Files:_ `docs/access-guide/`.
