// Target confirmation for the scripts that write to a database
// (`npm run role`, `npm run timelines:import`).
//
// WHY. `vercel env pull` leaves the PRODUCTION `DATABASE_URL` in `.env.local`,
// so a bare `npm run role set ...` or a non-dry-run import would otherwise hit
// production without anything on screen saying so. Before any write the script
// prints the host and database it is about to change and needs an explicit yes:
// `--yes` for scripted use, or `y` at an interactive prompt. With no terminal
// and no `--yes` it refuses. Reads and dry runs never call this.
//
// The password is never printed.

import { createInterface } from 'node:readline/promises';

export function describeTarget(url) {
  try {
    const u = new URL(url);
    return {
      host: u.hostname || '(none)',
      database: decodeURIComponent(u.pathname.replace(/^\//, '')) || '(default)',
    };
  } catch {
    return { host: '(unparseable)', database: '(unknown)' };
  }
}

async function promptLine(question) {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/**
 * Resolves true when the write may proceed. `ask`, `write` and `isTTY` are
 * injectable for tests.
 */
export async function confirmWrite({
  url,
  yes = false,
  isTTY = Boolean(process.stdin.isTTY),
  ask = promptLine,
  write = (s) => process.stderr.write(s),
}) {
  const { host, database } = describeTarget(url);
  write(`About to WRITE to database "${database}" on host ${host}.\n`);
  if (yes) return true;
  if (!isTTY) {
    write('Refusing: no terminal to confirm on. Re-run with --yes to write to this target.\n');
    return false;
  }
  const answer = (await ask('Type y to continue, anything else aborts: ')).trim().toLowerCase();
  if (answer === 'y' || answer === 'yes') return true;
  write('Aborted. Nothing was written.\n');
  return false;
}
