// The one definition of "an email address" both ends of an import use: the
// parser (src/importers/parseDevopsCsv.ts) scrubs a file in the browser, and the
// server (db/sources.ts) scrubs whatever payload arrives, so a payload built
// anywhere else cannot store an address either.
//
// NO IMPORTS: db/sources.ts loads this file by relative path under Node's type
// stripping, where the `@/` alias does not resolve.
//
// It errs towards removal. A DevOps identity is `Last, First <a@b.c>`, and the
// angle brackets go with the address; a stray word that looks like an address
// is lost, which costs a tag, never a leak.

/** An address, with or without the <> a DevOps identity wraps it in. */
const EMAIL_RE = /<?[^\s<>;,()"']+@[^\s<>;,()"']+\.[a-z]{2,}>?/gi;

/** True when the text holds anything shaped like an address. */
export function hasEmail(text: string): boolean {
  return /@[^\s@]+\.[a-z]{2,}/i.test(text);
}

/** More passes than any real value needs; the loop stops as soon as none is left. */
const MAX_PASSES = 20;

/**
 * The text with every address cut out (spaces tidied), and how many went.
 *
 * REPEATED UNTIL CLEAN. Removing a match can splice the text on either side of
 * it into a new address (`a@b<x@y.com>.co`), so one pass is not enough; this
 * repeats until `hasEmail` is false, bounded so hostile input cannot spin it.
 */
export function stripEmails(text: string): { text: string; removed: number } {
  let removed = 0;
  let out = text;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const next = out.replace(EMAIL_RE, () => {
      removed += 1;
      return '';
    });
    if (next === out) break;
    out = next;
    if (!hasEmail(out)) break;
  }
  return removed === 0 ? { text, removed } : { text: out.replace(/\s{2,}/g, ' ').trim(), removed };
}
