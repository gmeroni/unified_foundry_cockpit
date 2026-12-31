# UX audit: Project Planning and Delivery plans (December 2026)

A critique of the planner's surfaces as they stand on `main` at 801bd78: the Project
Planning home (List and Portfolio), the board (Split, Table, Gantt), the item drawer,
the selection bar, filters, Activity, the time machine, Planning settings, and the
Delivery Monitor page (`/plans`). It ranks what to fix; the fixes that do not change
scope ship in the PRs listed at the end, and the rest are decisions or follow-ups.

## How it was run

- **A planner's day, driven in a real browser** on a disposable store (the e2e
  seed, synthetic names): two small boards (2 groups, 5 items, a sub-item, a met and
  a violated link) and one **500-row board** (10 groups × 49 items, a chain of
  finish-to-start links). Screens at 1280 × 720, 1440 × 900 and 3440 × 1440, light and
  dark. Screenshots were kept outside the repository.
- **Two independent assessments** (impeccable critique): a design review against
  PRODUCT.md, DESIGN.md and `docs/timelines/design.md`, and the deterministic
  detector over `src/features/timelines` and `src/features/plans`. The detector found
  nothing (0 findings in both); everything below comes from the review and the walk.
- Numbers from the walk are a **dev build** (`next dev --webpack`), so read them as
  relative, not as production timings.

## Verdict

The board is a competent, honest planner. Late is a flag, a date and a word
everywhere; the claim headline ("52 items are overdue across 3 boards") is the best
authored line on the surface; dark mode holds; the dependency editor says what a
strict or flexible link does in a sentence. What lets it down is **edge craft at the
seams between panes**: clipped texts that run into each other at the splitter with
no cue that either side continues, a hover that lights one pane of two, a selection
bar and toasts that sit behind or on top of the drawer's scrim, and a Portfolio that
cannot be zoomed at all.

Heuristic scores (0–4): visibility of status 3 · match with the real world 3 · user
control 3 · consistency 2 · error prevention 2 · recognition over recall 2 ·
flexibility 3 · minimalist design 2 · error recovery 3 · help 1. **24 / 40.**

## Ranked fix list

P1 is a visible defect on the primary surface; P2 costs the planner time or trust;
P3 is polish. "Shipped" names the PR in this round ("this PR" is the one that adds
this audit); "Decision" means it changes what users see beyond a fix and is the
product owner's call.

| #   | Sev | Surface         | Finding                                                                                                                                                                                                                                                                                 | Fix                                                                                                                                      | Status                                                                        |
| --- | --- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1   | P1  | Split seam      | At the splitter, **two clipped texts run into one**: the table's scrolling Start column is cut mid-date ("19/11/2") and the label of a bar that starts left of the visible time area shows only its tail ("review"), so the seam reads "19/11/2review". Neither side says it continues. | A short fade on both sides of the seam (the table's scrolling window and the Gantt's left edge), so a cut reads as "continues this way". | Shipped (this PR): fade on the table side                                     |
| 2   | P1  | Portfolio       | **No zoom, scale, Today or Fit.** The Portfolio fits the whole span to the width; once that hits the floor scale it scrolls with no way back to today (backlog, design §3.2).                                                                                                           | The board's controls, per person, Fit by default.                                                                                        | Shipped #107                                                                  |
| 3   | P2  | Board ⋯ menu    | Ten items in a list the house Menu caps at 320px, so the last ones (Export CSV, Export JSON) sit below a cut with no cue that the list scrolls; Columns and Time machine repeat toolbar buttons.                                                                                        | Drop the two duplicates (Decision, see 17); a scroll cue on the house Menu belongs to every page's menus.                                | Decision                                                                      |
| 4   | P2  | Split           | The split pane's scrolling columns clip mid-glyph ("15/12/2", "15 Dec :") and the only sign they scroll is the proxy bar at the foot of the board.                                                                                                                                      | Covered by the seam fade in 1.                                                                                                           | Shipped (with 1)                                                              |
| 5   | P2  | Hover           | **Row hover lights only the pane under the pointer**; the eye cannot follow a row from its name to its bar on a wide screen (backlog; design §3.3 says both).                                                                                                                           | One delegated listener marks the row in both panes; no React state.                                                                      | Shipped #125                                                                  |
| 6   | P2  | Selection bar   | The bar **stays on top of the drawer's scrim** and is cut by the drawer. It belongs to the board, which is inert while the drawer is open.                                                                                                                                              | Hide it while a modal drawer is open.                                                                                                    | Shipped (this PR)                                                             |
| 7   | P2  | Toasts          | Toasts surface **behind the modal drawer**, where they are inert to assistive technology and easily missed (design §6.1; Modern Web Guidance: suppress until the modal closes).                                                                                                         | Hold the toast queue while a drawer is open; release on close.                                                                           | Shipped #125                                                                  |
| 8   | P2  | Selection bar   | **Bulk tags replace**; there is no "add tag" (backlog). Adding a tag to 20 rows today wipes their other tags.                                                                                                                                                                           | "Add tag" in the bar: a per-row union, one undo step.                                                                                    | Shipped #125                                                                  |
| 9   | P2  | Group menu      | **Change colour** is only in the drawer (backlog).                                                                                                                                                                                                                                      | A "Change colour" item on a group's row menu, the eight swatches.                                                                        | Shipped #125                                                                  |
| 10  | P2  | Pickers         | The **co-owner picker offers the owner** (backlog).                                                                                                                                                                                                                                     | Hide the row's owner from the co-owner list.                                                                                             | Shipped #125                                                                  |
| 11  | P2  | Permissions     | When a **permission downgrade removes the focused control**, focus falls to `<body>` and the keyboard user is lost (backlog).                                                                                                                                                           | Move focus to the board's heading and say why.                                                                                           | Shipped #125                                                                  |
| 12  | P2  | Save pill       | "Retry now" was listed as missing (backlog). **It exists**: the error pill carries it and it reloads and resumes the queue.                                                                                                                                                             | Backlog entry removed.                                                                                                                   | Done (already there)                                                          |
| 13  | P2  | Filters popover | Each section repeats its trigger's word ("Owner [Owner]"); the Filters button does not say how many filters are on.                                                                                                                                                                     | Trigger reads "Any owner" / the chosen names; the button reads "Filters (2)".                                                            | Shipped (this PR): trigger copy; the count was already on "Clear filters (N)" |
| 14  | P2  | 500 rows        | A 500-row board paints in **~8.7 s** (dev) with **1000 row nodes** (both panes, no windowing); 20 wheel steps took 2.7 s.                                                                                                                                                               | Row windowing or `content-visibility` per group.                                                                                         | Reported to perf-audit                                                        |
| 15  | P2  | Ultrawide       | At 3440 the board stage stops at the page's max width (about 1900px) and **still clips the End column**, while half the screen is empty. The ultrawide is 60% of the lead's use (PRODUCT.md).                                                                                           | Let the board page use `--page-wide` from 2560.                                                                                          | Decision (frame is shared with every page)                                    |
| 16  | P2  | Activity        | Entries say **who and not what**: "Fixture added a dependency", "Fixture changed 8 rows". The page's whole job is "who changed what".                                                                                                                                                   | Name the rows and fields in the line ("linked #7 Build pipeline to #8 Handover pack").                                                   | Follow-up (activity model)                                                    |
| 17  | P2  | Toolbar         | About **20 controls on two rows** in Split; Columns and Time machine also sit in the ⋯ menu; the Gantt group wraps to its own row at 1440.                                                                                                                                              | Drop the duplicates from the ⋯ menu; keep one home per command.                                                                          | Decision                                                                      |
| 18  | P2  | Drawer          | **Dependencies** (the product's differentiator) sit below twelve fields and off the first screen; Tags, ADO id and Sprint take equal weight even when empty.                                                                                                                            | Dependencies after the dates; empty integration fields under "More".                                                                     | Decision                                                                      |
| 19  | P3  | Levels          | The "1 2 3" level buttons carry no visible label; the spec draws "Levels 1 2 3".                                                                                                                                                                                                        | Visible "Levels" label before the group.                                                                                                 | Shipped (this PR)                                                             |
| 20  | P3  | Time machine    | "Before Fixture's edits · 0 rows" next to "Now · 8 rows" reads as if the board was empty, which it was not before the seed; on a real board "rows" means rows in that version, but the word does not say so.                                                                            | "8 rows in this version".                                                                                                                | Follow-up (copy)                                                              |
| 21  | P3  | Activity        | The back link sits **under** the h1 ("← Harbour Intake") while the board's sits before it ("← Boards").                                                                                                                                                                                 | One place for the back link on both pages.                                                                                               | Follow-up                                                                     |
| 22  | P3  | Dates           | Three date forms on one screen: 15/12/26 (cells), 15 Dec 2026 (footers), "Ends 21/01/27" (claim). The cell form is the person's Date format choice; the footer and claim ignore it.                                                                                                     | Footers and the claim follow the person's Date format.                                                                                   | Follow-up                                                                     |
| 23  | P3  | /plans          | With nothing imported, Delivery Monitor opens on a **gradient marketing hero** ("One import turns quotations into a burn") above the drop zone. Every other planning surface is product language with no hero (design §1.1).                                                            | Drop the hero on the empty state; the drop zone's own heading already makes the claim.                                                   | Decision (house style for the Monitor)                                        |

### What works and must survive any fix

1. **Late is never colour alone**: flag + date + word in the table, the bar label and
   the Portfolio alike, and red means late only.
2. **The claim headline and the board's claim line** ("Ends 21/01/27 with 1 item late ·
   24% done") are sentences, not labels, and they are computed.
3. **The dependency editor** names the effect of each choice in a sentence ("Moves this
   only when the link breaks.") and shows "Not met" beside the link that is broken.

## Not covered

- A view-only reader's board was not walked here; a11y-audit walks the same surfaces
  with each persona.
- `/plans` with an imported DevOps extract: the e2e seed has none, so Burn and Mapping
  were read in code only.
