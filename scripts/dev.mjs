#!/usr/bin/env node
// `npm run dev` — the Next dev server, on the one port this repo agrees on.
//
// TWO JOBS, both of which `vite` used to do with a flag.
//
// 1. THE PORT. It lives in package.json `config.devPort`; start-cockpit.cmd reads
//    the same field, so the launcher and the server cannot disagree. `next dev`
//    defaults to 3000 and has no way to read that field, so this does it. An
//    explicit PORT still wins — the agent harness sets one, and so does
//    playwright.config.ts.
//
// 2. FAIL FAST ON A TAKEN PORT. Vite had `--strictPort`; Next does not. Left to
//    itself, `next dev` finds the next free port and says so in a line nobody
//    reads — and Playwright, which is waiting on a fixed URL, then blocks until
//    its 180s timeout on an address nothing will ever answer. So the port is
//    probed here and a clash is an error.
//
//    The probe releases the port before Next binds it, so this is a check and not
//    a reservation. That window is microseconds wide and the alternative is a
//    three-minute silent hang; the e2e port is also deliberately one nothing else
//    uses (see playwright.config.ts).
//
// Everything after `--` is passed through: `npm run dev -- -H 127.0.0.1`.

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const port = Number(process.env.PORT || pkg.config.devPort);

// `-H` is the hostname Next will bind. Probe the same one, or a free port on
// 127.0.0.1 would look free while Next fails to bind 0.0.0.0.
const args = process.argv.slice(2);
const hostFlag = args.indexOf('-H') !== -1 ? args.indexOf('-H') : args.indexOf('--hostname');
const host = hostFlag === -1 ? undefined : args[hostFlag + 1];

await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', (e) =>
    reject(
      e.code === 'EADDRINUSE'
        ? new Error(
            `port ${port} is already in use. Stop whatever is on it, or set PORT to something else.`,
          )
        : e,
    ),
  );
  probe.listen(port, host, () => probe.close(resolve));
}).catch((e) => {
  console.error(`\n  ${e.message}\n`);
  process.exit(1);
});

const child = spawn('next', ['dev', '--port', String(port), ...args], {
  cwd: ROOT,
  stdio: 'inherit',
  shell: true,
});
child.on('exit', (code, signal) => process.exit(signal ? 1 : (code ?? 0)));
