# Timelines: the production import

A one-off. The existing plan lives in the old planning tool's `data/projects.json`.
This loads it once into the `tl_*` tables so Timelines opens with the real plan on
its first day. It is run by one person, from a terminal, against production, after
the module has shipped. The mapping and every judgement call are in
`db/timelinesImport.ts`; `scripts/timelines-import.mjs` is only the terminal around
it.

The real file never enters this repository. Keep it outside the worktree, and keep
the environment file below outside it too.

## Prerequisites

1. **The module is merged and deployed to production.**
2. **The migrations have been applied.** `0010` and `0011` apply on the first
   request the deployment serves, so open production once, signed in, before you
   run anything. The importer opens the store the same way and applies them itself
   if you forgot, but an import is not the place to discover a failed migration.
3. **You hold the export.** The live `projects.json`, not the copy embedded in the
   old tool's HTML, which is stale. The importer checks: it needs the `changeLog`
   and `budgetGroups` keys and at least 16 projects.
4. **Vercel CLI access** to the project, to pull the production variables.

## Run it

All commands run from the repository root.

**1. Pull the production environment to a scratch file.** Pick a path outside the
repository. The values are written to the file and never printed.

```bash
vercel env pull <scratch path>/prod.env --environment=production
```

**2. Dry run first.** The CLI does not read `.env.local`, deliberately: a script
that quietly picks up whichever database the working directory points at is how a
one-off lands in the wrong place. Name the file.

```bash
node scripts/timelines-import.mjs --file <path to projects.json> --env-file <scratch path>/prod.env --dry-run
```

A dry run is the real run inside a transaction that is rolled back, so a constraint
the data would trip appears here and not halfway through the write, and the counts
printed are the counts of a run that happened. It prints the host it connected to
(the host only, never credentials). Read it. If it is not production, stop.

**3. Compare the report with the table below.** Every number must match, and the
warning count must be zero on the 2026-12-17 export. If anything differs, do not
run for real; see [If the counts differ](#if-the-counts-differ).

**4. Run for real.** The same command without `--dry-run`.

```bash
node scripts/timelines-import.mjs --file <path to projects.json> --env-file <scratch path>/prod.env
```

**5. Delete the environment file.** It holds production credentials.

```bash
rm <scratch path>/prod.env
```

**6. Spot-check three boards** against the old tool, see [Spot-check](#spot-check).

**7. Grant access.** Administrators already hold Timelines `write`. Everyone else
needs a level from the admin panel (or
`npm run role set -- --sub "<sub>" --timelines read|write`). Nobody else sees the
module until you do.

## Expected counts

For the 2026-12-17 export. The importer computes its figures from the file it is
given and asserts them; these are what that export produced.

| Item                            | Count                  |
| ------------------------------- | ---------------------- |
| Boards                          | 16                     |
| Rows, level 1 / 2 / 3           | 467 (64 / 373 / 30)    |
| Dependencies, FS / SS / FF / SF | 93 (81 / 8 / 4 / 0)    |
| Milestones                      | 1                      |
| People                          | 38, of which 10 unused |
| Areas                           | 13                     |
| Budget groups                   | 2                      |
| Rows with an Azure DevOps id    | 163                    |
| Warnings                        | 0                      |

The 10 unused people own nothing on any board. They are imported anyway, because a
person is a planning input and not only a consequence of an assignment. The report
also lists 64 undated leaves; they are real, and they stay undated.

### If the counts differ

Do not "fix" the file or the data. The importer never repairs anything: it keeps
in-progress rows at 0%, milestones with a range, weekend dates, duplicate names, and
reports each. A reversed date range is normalised and warned. A level 3 directly
under a level 1 is promoted to level 2 with a warning, and rows before the first
level 1 go into a group named "General" with a warning. A warning on a later export
is therefore information about the data, not a failure. Run with `--verbose` to see
each one rather than the count per category. A **count** that differs from the
table on a **newer** export is expected; on the same export it is a bug, and the
real run should wait.

## Flags

```
node scripts/timelines-import.mjs --file <projects.json> [--dry-run] [--replace] [--force]
                                  [--env-file <path>] [--verbose]
node scripts/timelines-import.mjs --file <projects.json> --emails-only [--dry-run]
                                  [--env-file <path>] [--verbose]
```

| Flag            | Meaning                                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `--file`        | The export. Required.                                                                                                           |
| `--dry-run`     | Run everything in a transaction, roll it back, print the report. Without `DATABASE_URL` it uses a throwaway in-memory database. |
| `--replace`     | Delete the boards imported earlier, then import again.                                                                          |
| `--force`       | Accept a file that does not look like the live export. In replace mode, also delete boards someone has edited in the app.       |
| `--env-file`    | Read `DATABASE_URL` and friends from this file. Fills only variables that are unset or blank. Never printed.                    |
| `--verbose`     | Print every warning, not only the count per category.                                                                           |
| `--emails-only` | Skip the boards; only fill in owners' work emails for people already in the store. See "Work emails" below.                     |

**Default mode inserts what is missing.** A board is matched to the old project by
its id (`legacy_id`), so a second run skips every board already imported and changes
nothing. That makes the real run safe to repeat after a network failure.

**`--replace` deletes and re-imports.** It removes every board that carries a
`legacy_id`, which means every imported board, along with its rows, dependencies,
baselines and **quotation links** (these go by cascade), and its change feed and
retry ledger (these go by hand). Then it imports the file again. People, areas and
budget groups are upserted by name and never deleted, so replacing does not orphan
the people you have since edited.

**`--replace` refuses to run over work.** If any imported board has a change made
in the app by a person, the run stops with the boards named, because replacing would
destroy their edits and links. `--force` overrides that check, and it is a
deliberate loss: use it only on a database where nobody has started planning yet, or
after you have exported the boards you mean to lose (each board offers CSV and JSON
export).

`--force` also waives the check that the file looks like the live export (at least 16
projects, `changeLog` and `budgetGroups` present). Do not use it to get past a stale
file; get the live one.

**Exit codes.** 0: done, or a dry run that would succeed. 1: refused or invalid
input (stale file, replace over edited boards, missing `DATABASE_URL`, bad flags).
2: an error while running.

A real run without `DATABASE_URL` is refused on purpose. Without it the store would
be an in-memory database that vanishes at exit, and the import would succeed and
change nothing anybody can see.

## Spot-check

Open three boards in Timelines beside the same three in the old tool,
`UF_Projects.html`. Choose one large board, one with dependencies, and the one with
the milestone. For each, check:

- the number of groups, items and sub-items;
- the start and end of the board, and the percent done;
- the owners on five rows you pick at random;
- the dependencies on a row that has more than one, including its type and lag;
- that undated rows are undated and not filled in.

Then open one board's Gantt and confirm a linked pair of bars draws an arrow in the
direction the old tool drew it. Board dependency mode is `none` after an import, so
nothing moves when you look; the arrows show violations only.

## What is not imported

The report lists each of these with its count so the omission is visible.

| In the export                               | Why it is left out                                                                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `changeLog`                                 | History belongs to the tool that made it. Timelines' activity starts at the import.                                                         |
| `backlog`, `backlogAreas`                   | A different feature, not part of planning.                                                                                                  |
| `devops` (`last`, `removed`)                | Timelines reads DevOps effort from the cockpit's own extracts, never from a copy in the plan.                                               |
| `ui`, `share`, `titles`, `theme`, backups   | Per-user and per-session state, not shared data.                                                                                            |
| `collapsed` on rows, `planClosed` on boards | Collapse is personal. These seed each person's own first view only; they are not stored on the board and a board is never archived by them. |
| Emails                                      | Not by the board import: `--emails-only` loads them into their own table afterwards. See "Work emails" below and `PRODUCT.md`.              |

## Work emails

Production was imported before emails were kept. `--emails-only` fills them in, into
`tl_person_email` (migration 0013), for the Azure DevOps export's Assigned To:

1. Dry run against the target and read the counts: `--emails-only --dry-run --env-file <path>`.
   On the live export expect 36 owners with an email and 2 without, no warnings, and
   36 to add with nobody unmatched.
2. Run it for real: the same command without `--dry-run`.
3. Open Planning settings as an admin, switch the table to Work emails and check a few addresses.

A person is matched by name, the way the import matches owners. An address already
stored is **kept** even when the file differs (someone may have corrected it on the
People page); the report names those people. It prints names and counts, never an
address, and a second run changes nothing. To undo: `DELETE FROM tl_person_email` in a
transaction; nothing else reads the table.

## Rollback

The import only adds rows to tables nothing else reads. Before anyone has planned in
Timelines, the clean fix for a wrong import is `--replace` with the corrected file, which
removes every imported board and loads the file again. If you want the boards gone
and not reloaded, delete them from the app (a deleted board can be restored), or remove the rows by hand in a transaction on `tl_board`; rows, links
and baselines follow by cascade.

Once people have edited boards, an import cannot be undone cleanly. Export what you
want to keep (CSV or JSON per board), then use `--replace --force`.

To remove the module altogether, revert the release and redeploy. The `tl_*` and
`user_module_permission` tables stay in place, empty of meaning and harmless:
migrations are forward-only and additive, and nothing outside Timelines reads them.

## After the import

Delete your copy of the export if you no longer need it, and confirm
`<scratch path>/prod.env` is gone. Neither belongs on a disk that is backed up
to somewhere you do not control.
