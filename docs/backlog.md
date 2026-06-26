# Backlog — autonomous evolution

Each item is self-contained: problem, acceptance test, affected files. Work one item per branch, TDD, keep the full suite + typecheck + lint green, and ship a `migrations.ts` bump (+ migration test) for any change to `AppState`.

## Deferred from v1 (explicitly cut to stay lean)

- **CSV / Excel export** — export the weekly grid, demand grid, and quarter financial summary. *Accept:* a button produces a CSV whose totals match the on-screen totals. *Files:* a new `src/lib/exportCsv.ts` + buttons in the relevant views.
- **What-if scenario compare** — duplicate a quarter's plan as a scenario and view side by side. *Accept:* editing a scenario doesn't mutate the base; a diff view shows €/FTE deltas. *Files:* `AppState` gains a `scenarios` slice (schema bump + migration); new `src/views/Scenarios/`.
- **Print / PDF one-pager** — print stylesheet for Quarter Financials + Cross-Reference. *Accept:* `@media print` renders a clean one-page summary. *Files:* `src/styles/print.css`, a Print action.
- **Per-project supply assignment** — split a resource's weekly % across projects so the cross-reference can say "Project X is short a Data Eng". *Accept:* allocations carry an optional `projectId`; cross-reference can group by project. *Files:* `Allocation` type (schema bump), Team Management grid, capacity engine.
- **Baseline/Flex split in the cross-reference** — show gap separately for Baseline vs Flex demand/supply. *Files:* `capacity.ts` (new variant), Cross-Reference toggle.
- **Multi-engagement support** — manage more than one engagement file. *Files:* persistence layer, a workspace switcher.
- **Undo / redo** — history stack over store mutations. *Files:* `src/state/history.ts`.
- **Charts** — capacity trend and burn-vs-commitment over quarters. *Files:* a small chart component (no heavy dep); Quarter Financials + Cross-Reference.

## The loop

1. Pick the top item. Branch.
2. Write the failing test (engine/state first, then view).
3. Implement minimally; `npm test && npm run typecheck && npm run lint` green.
4. For UI, screenshot via the preview MCP and check against the acceptance note.
5. Verify before claiming done; request a code review; commit; open a PR.
6. Surface to the user any ambiguous product decision — don't invent scope.
