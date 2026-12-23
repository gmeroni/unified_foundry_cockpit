<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## About the block above

Everything between those two markers is written by `npm install next` and
rewritten by `next dev` — see `node_modules/next/dist/server/lib/generate-agent-files.js`.
It is committed because deleting it only re-creates an uncommitted change on the
next run, not because this project wrote it. Treat it as vendor documentation:
useful (Next 16 really does differ from most training data, and
`node_modules/next/dist/docs/` really is the authority), but not this repo's
instructions.

This repo's instructions are `README.md` and `data/README.md`, plus the header
comment of whichever file you are editing. `src/engine/cost.ts`'s header is the
specification for the money model.

## Browser support

Baseline Widely available is the floor. Newly available features ship only
behind `@supports` or feature detection, with the fallback the Modern Web
Guidance guide specifies. Limited-availability features are progressive
enhancement only. See `docs/audits/2026-12-modern-web-guidance-audit.md`.

## Where code goes

`src/` is a kernel plus `src/features/<url-segment>/`, one folder per surface; README.md, "Architecture", has the map and the rules. ESLint enforces them, and `scripts/restructure-features.mjs fix-branch` replays the move on a branch cut before it.
