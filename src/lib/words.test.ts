// The prose helpers, tested where they live.
//
// These cases were spread across cockpitModel.test.ts and dataModel.test.ts
// when the functions were spread across four view models. They are here now,
// with the two the extraction settled added: the CAP, which the four copies
// disagreed about, and the non-integer, which one copy got wrong.

import { describe, expect, it } from 'vitest';
import { cap, countWord, countWordCap, plural } from './words';

describe('countWord', () => {
  it('spells a count up to twelve and prints it past that', () => {
    expect(countWord(1)).toBe('one');
    expect(countWord(3)).toBe('three');
    expect(countWord(10)).toBe('ten');
    // ELEVEN AND TWELVE ARE THE EXTRACTION'S ONE BEHAVIOUR CHANGE. Cockpit's
    // and Contract's copies stopped at ten and rendered these as numerals;
    // Capacity's and Data's did not. The shared copy takes the longer list,
    // so the four screens now say the same thing about the same number.
    expect(countWord(11)).toBe('eleven');
    expect(countWord(12)).toBe('twelve');
    expect(countWord(13)).toBe('13');
    expect(countWord(40)).toBe('40');
  });

  // RECORDED AS A TRAP, NOT AS A FEATURE. The Cockpit's band note rendered
  // this into a sentence and produced "No of nine profiles have somebody
  // against them". A call site that can reach 0 needs a different sentence.
  it('calls zero "no", which is a word that cannot start every clause', () => {
    expect(countWord(0)).toBe('no');
  });

  // THE ONE PLACE THE FOUR COPIES DIFFERED IN BEHAVIOUR rather than in
  // length. dataModel.ts guarded the RANGE — `n >= 0 && n < WORDS.length` —
  // which says yes to 2.5 and then returns `undefined` from the lookup. The
  // nullish form tests the lookup, so a miss falls through to the numeral.
  it('falls through to the figure for a number no index can match', () => {
    expect(countWord(2.5)).toBe('2.5');
    expect(countWord(-1)).toBe('-1');
  });
});

describe('countWordCap and cap', () => {
  it('gives the sentence-initial form', () => {
    expect(countWordCap(6)).toBe('Six');
    expect(countWordCap(12)).toBe('Twelve');
    expect(countWordCap(13)).toBe('13');
    expect(countWordCap(0)).toBe('No');
  });

  it('raises the first letter and leaves the rest alone', () => {
    expect(cap('solution architect')).toBe('Solution architect');
    expect(cap('')).toBe('');
  });
});

describe('plural', () => {
  it('takes the singular at exactly one and the plural everywhere else', () => {
    expect(plural(1, 'person', 'people')).toBe('person');
    expect(plural(0, 'person', 'people')).toBe('people');
    expect(plural(2, 'person', 'people')).toBe('people');
  });

  it('defaults the plural to the singular plus s', () => {
    expect(plural(1, 'skill')).toBe('skill');
    expect(plural(3, 'skill')).toBe('skills');
  });
});
