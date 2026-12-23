---
name: wo-check
description: Reconcile a Work Order against the cockpit before it is drafted, signed, or defended. Use when drafting or reviewing a WO, when someone challenges a WO value or a funding line (D&A, EOS Core, EOS Growth, EOS Value), when asked "does WO0x tie to the estimates", when a give-back or delta between estimates and contracts is being calculated, or when a project's estimate must be split across two Work Orders. Also use before quoting any per-funding-source euro figure to a client.
---

# Reconciling a Work Order against the cockpit

## The one rule

**Never put a cockpit-derived number and a contract-document number in the same
sum.** Every reconciliation failure here has been that. Build two columns —
_what the cockpit computes_ and _what the document says_ — and subtract them.
A total assembled from both is a number nobody can defend.

## Run the sheet first

```bash
node .claude/skills/wo-check/wo-sheet.mjs WO08
```

Codes are optional (omit for every WO). It reads the **live Neon store**, loads
the app's own engine so the euros are the ones the app computes, and prints per
WO: computed value, descoped credit, signed override, variance and implied %,
every contracted project-quarter with its prorated estimate and funding split,
and **subtotals per funding source** — the figure that exists nowhere in the UI
and is the one a WO draft actually needs.

Read the script's header before changing anything: it migrates the production
database on open, and it prints real client names.

## What the cockpit does and does not know

|                                                             | Where it lives                                         |
| ----------------------------------------------------------- | ------------------------------------------------------ |
| A WO's total                                                | `sow.override_value`, one lump number                  |
| Which project-quarters sit on a WO                          | `project_wo`                                           |
| A project's whole client estimate                           | `project.client_estimate`                              |
| A project's funding split                                   | `project.funding_source` + `funding_split`             |
| **A WO's per-funding-source lines**                         | **nowhere — derived, see below**                       |
| **A WO's contractual split of one project across quarters** | **nowhere — derived, see below**                       |
| **A discount**                                              | **nowhere — only inferable from override vs computed** |

The bottom three are why a WO cannot be checked automatically. Say so rather
than implying the cockpit disagrees with the document on equal footing: on those
three the document is the only authority, and the cockpit is guessing.

## The derivation

`deriveOfficialContract(data, cost)` in `src/derive/contractOfficial.ts`:

- WO computed value = Σ prorated client **estimate** of its contracted
  project-quarters. Not the internal FTE×rate actual.
- `effective = override ?? (estimateComputed − credit)`. **The override wins**,
  and it absorbs discounts, negotiation and rounding invisibly.
- A descoped project credits against `credit_wo`, reducing the computed value.
- `archived` and `descoped` projects contribute no line.

`projectEstimateSplit(project, cost, { actualOverQuartersOnly: true })` in
`src/derive/project.ts` prorates a project's estimate across its quarters
**by computed cost share**. This is a staffing-shaped guess, not a contractual
split. When a project spans two WOs, this is the number that will disagree with
the document.

`fundingShares(project)` splits a project across its sources. Use it. It reads
`project.fundingSplit`, **not** flat `secondary_source` / `secondary_pct`
columns — hand-rolling it off the column names returns 0% for every dual-funded
project, which is the entire population worth checking.

## Traps

1. **Any local `data/cockpit.db` is stale.** A pre-Postgres snapshot, no longer used by the repo. It has disagreed
   with live about which projects sit on which WO. Always read live.
2. **`secondary_pct` is rounded to 2dp.** FEx & CS stores 25.22%, giving
   €45,446.44 on a €180,200 project. The proposal says **€45,450**. Quote the
   proposal figure to the client; the €3.56 is a modelling artifact.
3. **Read the project description.** They carry the proposal verbatim: the
   funding split, the scope lines and their euros, and sometimes the proposal's
   own known errors. That is the contractual source of truth, not the cockpit.
4. **The scaled-to-signed block in the sheet is an assumption**, true only if the
   override is a flat percentage across every line. Label it as such whenever
   you quote from it.
5. **Check both directions.** A WO line _below_ the estimate is under-contracted
   revenue, not a saving.

## Case: FEx & CS vs WO07/WO08, September 2026

Challenged on D&A. Recollected estimates €79,446 against WOs of €83,531, with
€4,085 unexplained. What the sheet shows:

- Estimate side correct. D&A on FEx & CS = 180,200 × 25.22% = **€45,446.44**
  (proposal: €45,450). Warehouse Design €25,000 + Warehouse Development €9,000.
- WO06 (€25,000) and WO07's Warehouse line (€9,000) tie exactly. The Warehouse
  track reconciles to zero; the whole gap is on FEx & CS.
- WO07's FEx & CS D&A figure of €15,978 is **the cockpit's own number**
  (63,353.61 × 25.22%), taken from the app. WO08's €35,757 came from a document.
  One sum, two sources — the failure this skill exists to prevent.
- The cockpit's Q4.26 D&A share is **€29,468.66**, €6,288 below the document.
- €35,757 is almost certainly the proposal's D&A _scope_ lines: Set2Sell
  ingestion €5,700 + Field Execution €30,000 = €35,700. The envelope closes as
  35,700 + 9,750, where 9,750 is half the €19,500 net Field Execution design.
  WO07 had already drawn €15,978 against a design component worth €9,750, then
  WO08 took the whole development line on top. That double-count is the delta.
- WO08 signed at €418,000 against €437,846 computed = **−4.53%**, so the "4%
  discount" is plausibly WO-wide, not line-specific. If it is, the D&A line nets
  to €28,290 and the direction of the delta **flips** to under-contracted.
- Open: WO07's true value, €24,200 (stated total) or €24,978 (stated parts).
  €778 turns on it and only the signed document settles it.

Delta range depending on which WO08 is authoritative: **−€1,179 to +€4,858.**
Give one number only after the document question is closed.

## Output

Two columns, cockpit and document, then the delta, then the range if the
document is ambiguous. Name which side each figure came from. If a number is
derived by proration or by scaling an override, say so in the same sentence.
