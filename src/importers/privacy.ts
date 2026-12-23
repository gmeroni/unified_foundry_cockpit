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

/** The text with every address cut out (spaces tidied), and how many went. */
export function stripEmails(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = text.replace(EMAIL_RE, () => {
    removed += 1;
    return '';
  });
  return removed === 0 ? { text, removed } : { text: out.replace(/\s{2,}/g, ' ').trim(), removed };
}
