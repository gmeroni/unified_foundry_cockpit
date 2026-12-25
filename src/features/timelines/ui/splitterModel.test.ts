// The splitter's defaults by viewport and its keyboard steps (design.md §6.9, §13 #4).

import { describe, expect, it } from 'vitest';
import {
  effectiveSplit,
  panelSplit,
  splitBasis,
  splitCeiling,
  splitDefault,
  splitterKey,
} from './splitterModel';

describe('viewport defaults and caps', () => {
  it('defaults 400 / 576 / 640 / 720 and caps 640 / 960', () => {
    expect(splitDefault(1024)).toBe(400);
    expect(splitDefault(1279)).toBe(400);
    expect(splitDefault(1280)).toBe(576);
    expect(splitDefault(1439)).toBe(576);
    expect(splitDefault(1440)).toBe(640);
    expect(splitDefault(2559)).toBe(640);
    expect(splitDefault(2560)).toBe(720);
    expect(splitCeiling(2559)).toBe(640);
    expect(splitCeiling(2560)).toBe(960);
  });

  it('reads the store default as unset, and clamps a stored width', () => {
    expect(effectiveSplit(null, 1440)).toBe(640);
    expect(effectiveSplit(300, 1440)).toBe(300);
    expect(effectiveSplit(100, 1440)).toBe(160);
    expect(effectiveSplit(900, 1440)).toBe(640);
    expect(effectiveSplit(900, 3000)).toBe(900);
  });
});

describe('splitterKey', () => {
  const base = { shiftKey: false, value: 400, min: 160, max: 640, fallback: 536 };
  it('steps 16, or 64 with Shift, inside the limits', () => {
    expect(splitterKey({ ...base, key: 'ArrowRight' })).toBe(416);
    expect(splitterKey({ ...base, key: 'ArrowLeft' })).toBe(384);
    expect(splitterKey({ ...base, key: 'ArrowRight', shiftKey: true })).toBe(464);
    expect(splitterKey({ ...base, key: 'ArrowRight', value: 635 })).toBe(640);
    expect(splitterKey({ ...base, key: 'ArrowLeft', value: 170 })).toBe(160);
  });
  it('Home and End jump to the limits, Enter resets', () => {
    expect(splitterKey({ ...base, key: 'Home' })).toBe(160);
    expect(splitterKey({ ...base, key: 'End' })).toBe(640);
    expect(splitterKey({ ...base, key: 'Enter' })).toBe(536);
  });
  it('leaves other keys alone', () => {
    expect(splitterKey({ ...base, key: 'a' })).toBeNull();
  });
});

describe('the split with the time machine panel open', () => {
  it('takes the board width as the basis only while the panel is open', () => {
    expect(splitBasis(1440, 1004, true)).toBe(1004);
    expect(splitBasis(1440, 1004, false)).toBe(1440);
  });

  it('caps the stored width at the default for the board width', () => {
    expect(panelSplit(640, 1004)).toBe(400);
    expect(panelSplit(null, 3004)).toBe(720);
    expect(panelSplit(200, 1004)).toBe(200);
  });
});
