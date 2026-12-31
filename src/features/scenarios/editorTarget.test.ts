// Where a click inside the scenario editor goes. Getting this wrong in one
// direction loads the live plan into a tab that thinks it is a scenario (the
// latch refuses, and the page reloads); in the other it strands a person in the
// scenario when they meant to leave. Both are pinned here.

import { describe, expect, it } from 'vitest';
import { editorPath, editorTarget } from './editorTarget';

const ORIGIN = 'https://cockpit.test';
const at = (path: string) => new URL(path, ORIGIN);

describe('editorTarget', () => {
  it("keeps the editor's own pages inside, with their query", () => {
    expect(editorTarget('sc-1', at('/scenarios/sc-1/edit'), ORIGIN)).toEqual({
      kind: 'inside',
      path: '/scenarios/sc-1/edit',
    });
    expect(editorTarget('sc-1', at('/scenarios/sc-1/edit/team?view=roster'), ORIGIN)).toEqual({
      kind: 'inside',
      path: '/scenarios/sc-1/edit/team?view=roster',
    });
  });

  it('rewrites the links Quotations and Team carry to each other to their scenario twins', () => {
    expect(editorTarget('sc-1', at('/demand'), ORIGIN)).toEqual({
      kind: 'inside',
      path: '/scenarios/sc-1/edit',
    });
    expect(editorTarget('sc-1', at('/?view=roster'), ORIGIN)).toEqual({
      kind: 'inside',
      path: '/scenarios/sc-1/edit/team?view=roster',
    });
  });

  it('sends every other page out, as a full URL for a hard navigation', () => {
    for (const path of [
      '/contract',
      '/roadmap',
      '/scenarios',
      '/scenarios/sc-1',
      '/scenarios/sc-2/edit',
      '/scenarios/sc-1/editor',
    ]) {
      expect(editorTarget('sc-1', at(path), ORIGIN)).toEqual({
        kind: 'outside',
        url: `${ORIGIN}${path}`,
      });
    }
    expect(editorTarget('sc-1', new URL('https://elsewhere.test/demand'), ORIGIN).kind).toBe(
      'outside',
    );
  });

  it('encodes the id', () => {
    expect(editorPath('a b/c')).toBe('/scenarios/a%20b%2Fc/edit');
  });
});
