# Backlog — autonomous evolution

Each item is self-contained: problem, acceptance test, affected files. Work one item per branch, TDD, keep the full suite + typecheck + lint green, and ship a `migrations.ts` bump (+ migration test) for any change to `AppState`.

## Deferred from v1 (explicitly cut to stay lean)

- **CSV / Excel export** — export the weekly grid, demand grid, and quarter financial summary. _Accept:_ a button produces a CSV whose totals match the on-screen totals. _Files:_ a new `src/lib/exportCsv.ts` + buttons in the relevant views.
- **What-if scenario compare** — duplicate a quarter's plan as a scenario and view side by side. _Accept:_ editing a scenario doesn't mutate the base; a diff view shows €/FTE deltas. _Files:_ `AppState` gains a `scenarios` slice (schema bump + migration); new `src/views/Scenarios/`.
- **Print / PDF one-pager** — print stylesheet for Quarter Financials + Cross-Reference. _Accept:_ `@media print` renders a clean one-page summary. _Files:_ `src/styles/print.css`, a Print action.
- **Per-project supply assignment** — split a resource's weekly % across projects so the cross-reference can say "Project X is short a Data Eng". _Accept:_ allocations carry an optional `projectId`; cross-reference can group by project. _Files:_ `Allocation` type (schema bump), Team Management grid, capacity engine.
- **Baseline/Flex split in the cross-reference** — show gap separately for Baseline vs Flex demand/supply. _Files:_ `capacity.ts` (new variant), Cross-Reference toggle.
- **Multi-engagement support** — manage more than one engagement file. _Files:_ persistence layer, a workspace switcher.
- **Undo / redo** — history stack over store mutations. _Files:_ `src/state/history.ts`.
- **Charts** — capacity trend and burn-vs-commitment over quarters. _Files:_ a small chart component (no heavy dep); Quarter Financials + Cross-Reference.

## Surfaced by the per-quarter capacity roster

- **`QuarterPicker`'s popover has no keyboard support of its own** — it is a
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
- **The Cockpit can open on a demand-bearing but unstaffed quarter** —
  `defaultQuarter` picks the initial `selectedQuarter` from
  `orderedQuarters(estimateMonths)`, which is every quarter carrying _demand_,
  with no regard for whether that quarter has a roster at all
  (`AppState.resourceQuarters`). A quarter can hold real project demand and
  zero roster rows, and the Cockpit renders straight onto its gap heatmap:
  every skill x month cell reads 0 supply against real demand — an all-red
  hero on first paint, for a quarter nobody has staffed yet. Now that capacity
  is per-quarter this is explainable rather than a mystery, and wants a
  product decision before it's built: either `defaultQuarter` prefers a
  quarter that has roster membership over one that merely has demand, or the
  Cockpit shows a "not staffed yet" banner instead of the heatmap when the
  selected quarter has none. _Accept:_ TBD pending that decision — pick one,
  then either a test proves the Cockpit never opens on an all-red heatmap
  while a staffed quarter is available (option a), or a test proves the
  banner replaces the heatmap on an unstaffed quarter (option b). _Files:_
  `src/state/quarter.tsx` (the `defaultQuarter` call, `:35`-`37`),
  `src/engine/time.ts` (`defaultQuarter`, `:70`-`84`),
  `src/views/Cockpit/index.tsx` and `GapHeatmap.tsx`.

## The loop

1. Pick the top item. Branch.
2. Write the failing test (engine/state first, then view).
3. Implement minimally; `npm test && npm run typecheck && npm run lint` green.
4. For UI, screenshot via the preview MCP and check against the acceptance note.
5. Verify before claiming done; request a code review; commit; open a PR.
6. Surface to the user any ambiguous product decision — don't invent scope.
