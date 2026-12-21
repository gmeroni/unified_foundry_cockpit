// Plan links in the client store: idempotent link / unlink, and -- the case the
// database's ON DELETE CASCADE cannot cover for the client -- every path that
// drops a project drops its links, or the next snapshot would carry a dangling
// link and the save would 400 on plan_link's foreign key.
//
// The tag rules, the factor and the burn archive left the store in A3; their
// rules are tested where they live now, src/domain/monitor.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { fxState } from '@/test/fixtures';
import { seedState } from './seed';
import { useStore } from './store';

const s = () => useStore.getState();
const ids = () => s().data.projects.map((p) => p.id);

beforeEach(() => {
  s().resetToSeed();
});

describe('linkPlan / unlinkPlan', () => {
  it('links, and linking again returns the SAME state (idempotent, no save)', () => {
    const [a] = ids();
    s().linkPlan(a!, 'plan-1');
    expect(s().data.planLinks).toEqual([{ projectId: a, planId: 'plan-1' }]);
    const before = s().data;
    s().linkPlan(a!, 'plan-1');
    expect(s().data).toBe(before);
  });

  it('is many-to-many: one plan on two quotations, one quotation on two plans', () => {
    const [a, b] = ids();
    s().linkPlan(a!, 'p1');
    s().linkPlan(b!, 'p1');
    s().linkPlan(a!, 'p2');
    expect(s().data.planLinks).toHaveLength(3);
  });

  it('refuses a link to an unknown project and an empty plan id, and trims the id', () => {
    const [a] = ids();
    const before = s().data;
    s().linkPlan('ghost', 'p1');
    s().linkPlan(a!, '   ');
    expect(s().data).toBe(before);
    s().linkPlan(a!, '  p1 ');
    expect(s().data.planLinks).toEqual([{ projectId: a, planId: 'p1' }]);
  });

  it('unlinks one pair, and unlinking a pair that is not there is a no-op', () => {
    const [a, b] = ids();
    s().linkPlan(a!, 'p1');
    s().linkPlan(b!, 'p1');
    s().unlinkPlan(a!, 'p1');
    expect(s().data.planLinks).toEqual([{ projectId: b, planId: 'p1' }]);
    const before = s().data;
    s().unlinkPlan(a!, 'p1');
    expect(s().data).toBe(before);
  });
});

describe('removing a project prunes its links in client state', () => {
  it("removeProject drops that project's links and keeps the others", () => {
    const [a, b] = ids();
    s().linkPlan(a!, 'p1');
    s().linkPlan(a!, 'p2');
    s().linkPlan(b!, 'p1');
    s().removeProject(a!);
    expect(s().data.planLinks).toEqual([{ projectId: b, planId: 'p1' }]);
  });

  it('replaceAll (Data -> Import) prunes links to projects the file does not carry', () => {
    const [a] = ids();
    const incoming = fxState({ planLinks: [{ projectId: 'ghost', planId: 'p' }] });
    s().linkPlan(a!, 'p1');
    s().replaceAll(incoming);
    expect(s().data.planLinks).toEqual([]);
  });

  it('resetToSeed leaves no link behind', () => {
    s().linkPlan(ids()[0]!, 'p1');
    s().resetToSeed();
    expect(s().data.planLinks).toEqual(seedState().planLinks);
  });

  it('an unrelated edit keeps the links array identity', () => {
    s().linkPlan(ids()[0]!, 'p1');
    const links = s().data.planLinks;
    s().removeProject(ids()[1]!);
    expect(s().data.planLinks).toBe(links);
  });
});
