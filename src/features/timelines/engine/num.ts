// Row numbers: the "#n" a person quotes in a conversation. Stable under moves,
// unique among live rows, and a freed number is reused (the planning tool this
// replaces behaves the same).

/** The smallest positive integer not in `used`. */
export function lowestFreeNum(used: Iterable<number>): number {
  const seen = new Set(used);
  let n = 1;
  while (seen.has(n)) n += 1;
  return n;
}
