# Resource & Budget Cockpit

A local-first web app for a delivery lead to reconcile **staffing**, **project demand**, and **quarter finances** in one place — replacing the spreadsheet tangle.

It answers two questions at a glance:

- **"Do I need more or fewer people in a given month?"** — by cross-referencing the team you've staffed (weekly %) against what your projects demand (monthly FTE by skill).
- **"Are we still inside the SOW this quarter?"** — by computing each quarter's actual contract value from project demand and comparing it to your committed figure, carrying credit/debit forward.

## The six surfaces

| View | What it does |
|---|---|
| **Team Management** | Weekly allocation grid (resources × ISO weeks, 0–100%) per quarter — the supply you've staffed. |
| **Project Estimation** | Per-project demand grid (skill × month, FTE) with live €. Each line is Baseline or Flex. |
| **Cross-Reference** | Supply-vs-demand gap heatmap by skill × period. Red = need more, teal = need fewer. |
| **Projects & SOW** | Project register: SOW link, priced/unpriced flag, dates, computed total €. |
| **Quarter Financials** | Committed vs actual, variance, and credit/debit carryover across quarters. |
| **Admin** | Skill profiles (+ premium-flex flag), rate card, fiscal-year config, business-day overrides, data import/export. |

## The money model

- Each **demand line** (project × skill × month) is tagged **Baseline** or **Flex** and valued `FTE × business-days-in-month × rate`.
- Rates (€/day, editable in Admin): **Baseline 833**. Flex rates depend on when the project was created — projects created before the rate cutoff (2026-08-31) bill the legacy **Flex 520 / Flex premium 1120**; projects created on/after it bill the corrected **Flex 395 / Flex premium 840** (from the USD→EUR conversion of the $450 / $960 source rates). Premium applies to skill profiles flagged premium — seeded as SME, Change Manager, Architect.
- A quarter's **actual** = Σ demand-line cost. **Variance** = your committed figure − actual. The running **carry-out** threads through quarters: positive = credit (headroom), negative = debit (scoped beyond the SOW).
- Capacity (the cross-reference) reconciles weekly supply % (rolled up business-day-weighted into monthly FTE by skill) against monthly demand FTE.

## Data & persistence

Local-first, single source of truth is a JSON file you control:

- **Autosave** to the browser (`localStorage`) on every change.
- **Save / Open** a real `.json` file via the File System Access API (Chrome/Edge on `https`/`localhost`).
- **Export / Import** JSON everywhere as a universal fallback. State is schema-versioned with a migration framework.

No backend, no accounts, no data leaves your machine.

## Develop

```bash
npm install
npm run dev        # Vite dev server (http://localhost:5173)
npm test           # Vitest — engine math, state, and view tests
npm run typecheck  # tsc --noEmit (strict)
npm run lint       # eslint
npm run build      # tsc + vite build -> dist/
```

In dev, the browser console exposes `loadSampleData()` (seeds a realistic engagement) and `cockpit` (the Zustand store) for manual QA.

## Architecture

- **`src/engine/`** — pure, fully unit-tested calculation core: `time` (fiscal/quarter/ISO-week math), `rates`, `money` (cost + carryover), `capacity` (supply/demand/gap). No React.
- **`src/state/`** — one Zustand store + selector hooks, validation, persistence, migrations.
- **`src/components/`** — app shell, a reusable keyboard-navigable `DataGrid`, editable cells, UI primitives.
- **`src/views/`** — the six surfaces, each a thin layer over the store + engine.
- **`src/domain/`** — types and seed data.

Deployed as a static bundle to GitHub Pages (`.github/workflows/deploy.yml`).
