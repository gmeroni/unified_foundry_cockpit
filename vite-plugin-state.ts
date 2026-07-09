// Dev/preview-server persistence: a tiny middleware that stores the cockpit's
// AppState as a JSON file in the project folder (data/cockpit-state.json).
//
// This makes the ON-DISK FILE the source of truth: every browser that hits the
// dev server shares the same data, and it survives browser-storage clears. The
// production static build has no server, so the app falls back to localStorage
// there (see src/state/persistence.ts).
//
//   GET  /api/state -> 200 {json} if the file exists, 204 if not yet saved.
//   PUT  /api/state -> writes the body to the file (atomically), 200 { ok: true }.

import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const ROUTE = '/api/state';
const MAX_BODY = 25 * 1024 * 1024; // 25 MB guard against runaway bodies

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('request body too large'));
        req.destroy();
        return;
      }
      data += chunk.toString('utf8');
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

/** Write via a temp file + rename so a crash mid-write can't truncate the store. */
async function writeAtomic(file: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, file);
}

function makeMiddleware(dataFile: string) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const url = (req.url ?? '').split('?')[0];
    if (url !== ROUTE) {
      next();
      return;
    }

    if (req.method === 'GET') {
      fs.readFile(dataFile, 'utf8').then(
        (text) => {
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(text);
        },
        (err: NodeJS.ErrnoException) => {
          if (err.code === 'ENOENT') {
            res.statusCode = 204; // nothing saved yet
            res.end();
          } else {
            res.statusCode = 500;
            res.end(JSON.stringify({ error: err.message }));
          }
        },
      );
      return;
    }

    if (req.method === 'PUT' || req.method === 'POST') {
      readBody(req)
        .then(async (body) => {
          try {
            JSON.parse(body); // never write anything that isn't valid JSON
          } catch {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'invalid JSON' }));
            return;
          }
          await writeAtomic(dataFile, body);
          res.setHeader('Content-Type', 'application/json');
          res.statusCode = 200;
          res.end(JSON.stringify({ ok: true }));
        })
        .catch((e: unknown) => {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
        });
      return;
    }

    res.statusCode = 405;
    res.end();
  };
}

/** Vite plugin: serves the AppState file API on both the dev and preview servers. */
export function statePersistence(options: { fileName?: string } = {}): Plugin {
  const fileName = options.fileName ?? 'data/cockpit-state.json';
  return {
    name: 'ufrm-state-persistence',
    configureServer(server) {
      const dataFile = path.resolve(server.config.root, fileName);
      server.middlewares.use(makeMiddleware(dataFile));
    },
    configurePreviewServer(server) {
      const dataFile = path.resolve(server.config.root, fileName);
      server.middlewares.use(makeMiddleware(dataFile));
    },
  };
}
