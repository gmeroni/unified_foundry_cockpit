// OffListMark — "this project's name is not on the standard list", beside the
// name in both of a card's states: the collapsed row's `.pc-sum__name` and the
// expanded header's `.attr-bar__title`.
//
// A CAUTION, NOT AN ERROR, so the warn ink and never the deficit one: an
// off-list name is allowed and saves like any other (src/domain/projectNames.ts
// -- the list suggests and flags, it never refuses). The visible word is the
// second channel, because colour is never the only one (DESIGN.md), and it is
// short on purpose: the full sentence is the tooltip and the screen-reader
// text, and a card row has no room for it.
//
// THE SUGGESTION IS THE USEFUL HALF. "Upload Hub - Q4.26" is off the list
// because "Upload Hub" is on it; saying which standard name it probably meant
// turns the mark from a complaint into the fix. Where nothing fits, the mark
// says where the list lives instead.
//
// NOT FOCUSABLE. A tab stop per card for a tooltip would double the stops in a
// list of twenty cards; the sentence reaches a screen reader through the
// hidden text, and the visible word carries the meaning to everyone else.

export function OffListMark({ note }: { note: string }) {
  return (
    <span className="offlist-mark" title={note}>
      <span className="offlist-mark__word" aria-hidden="true">
        off list
      </span>
      <span className="dm-sr">{note}</span>
    </span>
  );
}

export default OffListMark;
