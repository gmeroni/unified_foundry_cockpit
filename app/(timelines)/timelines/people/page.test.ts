// /timelines/people is Project Planning's settings page now. The old address sends
// the reader on with a TEMPORARY redirect: `redirect`, never `permanentRedirect`,
// because a browser caches a 308 for good (the page's header has the argument).

import { describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ redirect: vi.fn(), permanentRedirect: vi.fn() }));
vi.mock('next/navigation', () => nav);

import TimelinesPeople from './page';

describe('/timelines/people', () => {
  it('redirects to /timelines/settings, temporarily', () => {
    TimelinesPeople();
    expect(nav.redirect).toHaveBeenCalledWith('/timelines/settings');
    expect(nav.permanentRedirect).not.toHaveBeenCalled();
  });
});
