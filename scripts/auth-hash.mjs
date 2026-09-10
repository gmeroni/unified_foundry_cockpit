#!/usr/bin/env node
// `npm run auth:hash` — turn a password you choose into the hash you paste into
// Vercel. YOU run this. Nobody else ever sees the password, including whoever is
// helping you set this up.
//
//   npm run auth:hash            # prompts twice, echoes nothing
//   cat pw.txt | npm run auth:hash   # non-interactive; reads stdin, prints the hash
//
// WHAT IT PRINTS. One line on STDOUT: the `scrypt$…` string. Everything else --
// the prompts, the AUTH_SECRET suggestion, the instructions, every error -- goes
// to STDERR. So `npm run auth:hash > hash.txt` captures exactly the hash and
// nothing else, and a terminal shows you both.
//
// TWO FORMS, AND THEY ARE NOT INTERCHANGEABLE. Vercel stores a value verbatim,
// so the bare stdout line is what goes there. `.env.local` is read by @next/env,
// which runs dotenv variable expansion, and a `scrypt$N$r$p$salt$key` string is
// five variable references -- unescaped it silently expands to nothing and the
// gate fails CLOSED. So the instructions on stderr also print ready-made
// `.env.local` lines with the `$` escaped, from `envFileLine` in
// server/auth/password.ts, which carries the measured cases. The bare value on
// stdout is deliberately NOT escaped: escaping it would break the Vercel paste
// and the `> hash.txt` contract above.
//
// WHAT IT NEVER DOES, which is the whole reason this is a script rather than an
// instruction:
//   * echo the password. Interactively the TTY is put in raw mode with echo off,
//     and the only feedback is that the prompt does not move.
//   * put the password in a message. No error, no stack, no log line, no exit
//     code path composes a string containing it -- and `server/auth/password.ts`
//     is written to the same rule, so there is nowhere downstream for it to leak
//     either.
//   * write it anywhere. Nothing here touches the filesystem. The buffer is
//     overwritten before the process exits, which is worth exactly as much as it
//     sounds against a swapped page and is done anyway because it costs a line.
//   * take it as an ARGUMENT. `--password=…` would put it in your shell history,
//     in the process table for every user on the machine, and in npm's own
//     `npm_config_*` environment. There is deliberately no such flag.
//
// THE FORMAT AND THE COST COME FROM server/auth/password.ts, imported rather
// than restated: the verifier and the minter cannot disagree about a hash format
// if there is only one definition of it. Node strips the types from that module
// natively (22.18+, and .nvmrc says 22), which is the same mechanism
// db/portability.test.ts already depends on.
//
// THE LENGTH FLOOR IS ENFORCED HERE AND NOWHERE ELSE, because this is the one
// moment the plaintext exists. `MIN_PASSWORD_LENGTH`'s own comment carries the
// argument: this deployment has no cross-instance rate limiter, so the entropy
// of the password is not a recommendation.

import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import {
  encodeScryptHash,
  envFileLine,
  KEY_BYTES,
  MIN_PASSWORD_LENGTH,
  SALT_BYTES,
  SCRYPT_PARAMS,
} from '../server/auth/password.ts';
import { MIN_SECRET_LENGTH } from '../server/auth/session.ts';

const say = (line = '') => process.stderr.write(`${line}\n`);

/**
 * Read a line from a TTY without echoing it.
 *
 * Raw mode means this receives every keystroke and is responsible for all of
 * them. The set handled is the set that matters for a password prompt: Enter
 * ends the line, Backspace and Delete remove a character, Ctrl-C and Ctrl-D
 * abort. Everything else is appended -- including arrow keys as their escape
 * sequences, which is a known wart of every raw-mode password prompt and is
 * strictly better than the alternative of interpreting them wrongly.
 *
 * THE TTY IS ALWAYS RESTORED. Raw mode with echo off survives the process, so an
 * abort that skipped the restore would leave the user typing into a terminal
 * that shows nothing. Hence the single `finish` path.
 */
function readSecretFromTty(prompt) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stderr.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const finish = (error, result) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      process.stderr.write('\n');
      if (error) reject(error);
      else resolve(result);
    };

    // Keystrokes as CODE POINTS rather than as literal control characters in
    // the source: a raw control byte in a string literal is invisible in a
    // diff and in a review, and this handler is the one place a wrong
    // comparison would silently append Ctrl-C to the password rather than abort.
    const ENTER = [13, 10];
    const ABORT = [3, 4]; // Ctrl-C, Ctrl-D
    const ERASE = [8, 127]; // Backspace, Delete

    const onData = (chunk) => {
      for (const ch of chunk) {
        const code = ch.codePointAt(0);
        if (ENTER.includes(code)) {
          finish(null, value);
          return;
        }
        if (ABORT.includes(code)) {
          // The user asked to stop. Worded so it cannot be mistaken for a
          // validation failure, and carrying nothing they typed.
          finish(new Error('cancelled.'));
          return;
        }
        if (ERASE.includes(code)) {
          value = value.slice(0, -1);
          continue;
        }
        value += ch;
      }
    };

    stdin.on('data', onData);
  });
}

/** Read everything on stdin, for the piped case. Trailing newline stripped; nothing else touched. */
function readSecretFromPipe() {
  return new Promise((resolve, reject) => {
    let text = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      text += chunk;
    });
    process.stdin.on('end', () => resolve(text.replace(/\r?\n$/, '')));
    process.stdin.on('error', reject);
  });
}

/**
 * The password, however it arrives.
 *
 * Interactively it is asked for TWICE and the two must match. That is not
 * politeness: the hash is the only copy, so a typo here is a deployment nobody
 * can sign in to, discovered after the hash is already pasted into Vercel. The
 * comparison is a plain `===`, and deliberately so -- both sides are the user's
 * own input in their own process, so there is no attacker to time.
 *
 * Piped, it is read once. A pipe has nothing to confirm against and the caller
 * is a script.
 */
async function readPassword() {
  if (!process.stdin.isTTY) return readSecretFromPipe();

  const first = await readSecretFromTty('Password (not echoed): ');
  const second = await readSecretFromTty('Again: ');
  if (first !== second) {
    // Neither value is printed, and neither length is. "They differ" is the
    // whole of what this can safely say.
    throw new Error('the two entries do not match. Nothing was hashed; run it again.');
  }
  return first;
}

async function main() {
  let password = await readPassword();

  if (password.length < MIN_PASSWORD_LENGTH) {
    // The LENGTH is in the message and the password is not. The floor is public
    // -- it is documented in the README and in server/auth/password.ts -- so
    // naming it costs nothing and refusing without naming it would be a wall.
    throw new Error(
      `that password is shorter than ${MIN_PASSWORD_LENGTH} characters.\n\n` +
        `  This deployment has no cross-instance rate limiter (server/auth/login.ts\n` +
        `  says why not, and what would), so the cost of a guess is scrypt's ~150ms\n` +
        `  and nothing else. Length is what makes that infeasible. Four or five\n` +
        `  unrelated words is easy to type and far past the floor.`,
    );
  }

  const salt = randomBytes(SALT_BYTES);
  const key = await promisify(scrypt)(password, salt, KEY_BYTES, {
    ...SCRYPT_PARAMS,
    maxmem: 256 * SCRYPT_PARAMS.N * SCRYPT_PARAMS.r,
  });

  // Overwritten rather than merely dropped. It is a JavaScript string, so this
  // rebinds the variable and does not scrub the original allocation -- said
  // plainly because a comment claiming otherwise would be exactly the kind of
  // false safety assertion this repo has already been bitten by. What it does
  // buy: nothing below this line can reach the value, so no later edit can
  // accidentally print it.
  password = '';

  const hash = encodeScryptHash({ ...SCRYPT_PARAMS, salt, key });

  const secret = randomBytes(48).toString('base64url');

  say();
  say('  AUTH_PASSWORD_HASH  (this line is on stdout; safe to share with whoever deploys)');
  say();
  process.stdout.write(`${hash}\n`);
  say();
  say('  AUTH_SECRET  (a fresh one, generated here — signs the session cookie)');
  say();
  say(`  ${secret}`);
  say();
  say('  Both are needed, in both places:');
  say('    * Vercel  -> Project Settings -> Environment Variables (encrypted).');
  say('                 Paste the hash EXACTLY as printed above — Vercel stores a');
  say('                 value verbatim, so nothing needs escaping there.');
  say('    * locally -> .env.local, which .gitignore already excludes. Use THESE');
  say('                 lines, not the bare value above:');
  say();
  say(`      ${envFileLine('AUTH_PASSWORD_HASH', hash)}`);
  say(`      ${envFileLine('AUTH_SECRET', secret)}`);
  say();
  // The two forms differ for a reason the reader will otherwise "fix". Vercel
  // stores a value; .env.local is READ BY A PARSER THAT EXPANDS IT, and a scrypt
  // hash is all `$`. server/auth/password.ts's envFileLine carries the four
  // measured cases; this is the one-line version of it.
  say('      The backslashes are not decoration. @next/env expands `$…` in every');
  say('      .env value, which silently destroys a scrypt hash — and the gate then');
  say('      fails CLOSED, refusing every request and every login. `vercel env pull`');
  say('      writes double-quoted values, so a pulled .env.local has this bug by');
  say('      default; re-paste the line above over what it wrote.');
  say();
  say(`  AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters or the app refuses`);
  say('  every request. Changing AUTH_PASSWORD_HASH signs everyone out immediately.');
  say();
}

main().catch((error) => {
  say(`\n  ${error.message}\n`);
  process.exit(1);
});
