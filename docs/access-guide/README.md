# Access guide

A Word guide (`Cockpit-Access-Guide.docx`) that walks a new person through
getting into the cockpit: sign-up, the passkey, awaiting approval. The screens
in it are real production screenshots, captured by script.

| File                | What it does                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------- |
| `capture-auth0.mjs` | Creates one real account with a virtual passkey and shoots every screen into `screenshots/` |
| `reshoot-auth0.mjs` | Re-shoots without creating an account, signing in with the passkey the capture saved        |
| `overlay.mjs`       | Draws the numbered annotations on a page before a shot                                      |
| `build-guide.cjs`   | Builds the docx from `screenshots/` (CommonJS, because the repo is `"type": "module"`)      |

## Capture

```
node docs/access-guide/capture-auth0.mjs firstname.lastname@example.com
```

Use a fresh `@example.com` address each time: it creates a real `pending` account
in the production tenant. The test passkey is saved to `.access-guide-auth/test-passkey.json`
(gitignored); `reshoot-auth0.mjs` takes that path as its argument.

## Build

```
npm run guide:build
```

Writes `docs/access-guide/Cockpit-Access-Guide.docx`. The text carries a
`[Contact]` placeholder: fill it in before you send the guide.

## What is not committed

`screenshots/` and the `.docx` are gitignored. The screenshots show the role
model from before page access (migration 0012: per-page None, View, Edit), so the
guide is out of date until they are reshot. The backlog item "Reshoot the access
guide" tracks it.
