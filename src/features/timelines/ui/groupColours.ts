/**
 * The eight group colours (the `--tl-group-*` tokens), token and name, in the order
 * the drawer's Colour select and the group row menu's "Change colour" list them.
 * A group without a colour paints Slate.
 */

export const GROUP_COLOURS = [
  ['tl-group-1', 'Blue'],
  ['tl-group-2', 'Brown'],
  ['tl-group-3', 'Teal'],
  ['tl-group-4', 'Plum'],
  ['tl-group-5', 'Green'],
  ['tl-group-6', 'Cyan'],
  ['tl-group-7', 'Olive'],
  ['tl-group-8', 'Slate'],
] as const;

export type GroupColour = (typeof GROUP_COLOURS)[number][0];

export const DEFAULT_GROUP_COLOUR: GroupColour = 'tl-group-8';
