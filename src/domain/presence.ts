// Board presence (RQ-0022): the one key both ends compute for "who else is on
// this board, what they selected, and whether the server will hold". Pure and
// import-free, so the browser and the change-feed route (server/, loaded by
// bare node) share it by relative path.
//
// WHY A KEY ON THE WIRE. A held change-feed request answers when presence moves.
// A colleague who arrives in the gap between one answer and the next request
// would otherwise wait for the next edit or the 20 s timeout to show up. So the
// client sends the key of the presence it holds (`seen`), and the server answers
// at once when its own key differs. FNV-1a, 32 bits, 8 hex digits: a collision
// costs one missed wake until the next answer, nothing more.

/** The parts of a feed answer the key covers, as TlChangesResponse carries them. */
export interface PresenceKeyInput {
  live: boolean;
  people: ReadonlyArray<{ name: string; rowIds: readonly string[] }>;
}

/** 8 lower-case hex digits. Same input, same key, on either end. */
export function presenceKey(input: PresenceKeyInput): string {
  const text = JSON.stringify([input.live, input.people.map((p) => [p.name, [...p.rowIds]])]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** A `seen` query value as the route accepts it. */
export function isPresenceKey(value: string): boolean {
  return /^[0-9a-f]{8}$/.test(value);
}
