// words.ts — the four prose helpers every generated sentence in this app is
// built out of.
//
// WHY THIS FILE EXISTS. Four view models had their own copy: Cockpit's and
// Contract's were byte-identical, and Capacity's and Data's were the same
// functions over a longer word list. Three of the four said in a comment that
// they were duplicates waiting for this extraction — contractModel.ts named
// this path, `src/lib/words.ts`, in as many words, and capacityModel.ts said
// "when the extraction lands they collapse into one". This is that landing.
//
// THEY COLLAPSE ONTO THE LONGER LIST, which is a real change to two views and
// not a pure move, so it is argued rather than slipped in. Cockpit and
// Contract capped at ten and rendered "11" and "12" as numerals; Capacity and
// Data went to twelve. Twelve is the right cap and the split was an accident
// of which file was written first: the one place the difference is reachable
// is a horizon of eleven or twelve quarters in contractModel's hatch sentence,
// where "twelve of twelve quarters carry an unsigned project" is the sentence
// the rule about prose was written to produce, and "12 of 12" is the readout
// it was written to avoid. Two views keeping a shorter list would also mean a
// shared module half the app could not use, which is the failure mode a
// shared module exists to prevent.
//
// WHAT IS *NOT* HERE. `listOf` (Capacity) and `listPhrase` (Data) are the same
// function under two names and are a second extraction, deliberately left: the
// hand-back that asked for this one named three functions, and folding a
// fourth in under a rename touches two more call sites in a directory this
// change otherwise only imports from. Flagged, not done.

/**
 * 'no' … 'twelve', then the digits.
 *
 * ZERO IS "NO" AND THAT IS A TRAP WITH A RECORDED COST. The Cockpit's band
 * note rendered `countWord(0)` into a sentence and produced "No of nine
 * profiles have somebody against them"; capacityModel.ts carries the same
 * warning over its own former copy. A call site that can reach 0 needs a
 * different sentence, not a different word.
 */
const WORDS = [
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
];

/**
 * A count, as a word up to twelve and as a figure past it.
 *
 * IN PROSE ONLY. Every number that is a MEASUREMENT stays a numeral in a
 * tabular face — this is for the headline and the lede, where "short three
 * skills" is a claim and "short 3 skills" is a readout.
 *
 * `?? String(n)` AND NOT A RANGE GUARD, which is the one place the four copies
 * actually differed in behaviour rather than in length. dataModel.ts wrote
 * `n >= 0 && n < WORDS.length ? WORDS[n] : String(n)`, and that returns
 * `undefined` for a non-integer in range — `WORDS[2.5]` is a miss, but the
 * guard has already decided the index is good. The nullish form cannot do
 * that, because it tests the lookup rather than the number.
 */
export function countWord(n: number): string {
  return WORDS[n] ?? String(n);
}

/** 'Six' / 'Twelve'. The sentence-initial form of {@link countWord}. */
export const countWordCap = (n: number): string => cap(countWord(n));

/** First letter up. Exported because two view models use it on their own strings. */
export const cap = (s: string): string => s.replace(/^\w/, (c) => c.toUpperCase());

/** `plural(1, 'person', 'people')` → 'person'; the default is `${one}s`. */
export const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);
