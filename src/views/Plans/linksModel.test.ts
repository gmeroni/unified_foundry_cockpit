// The Links view's decisions, the hero's claim and the report's claim: every
// sentence the page asserts is computed here, so every sentence is pinned here.

import { describe, expect, it } from 'vitest';
import { PlanImportError } from '@/plans/errors';
import { PlanSourcesFailure } from '@/state/planSources';
import { heroClaim, heroEyebrow, heroFigures, heroLede, importLines } from './heroModel';
import { importErrorMessage, importFile } from './importModel';
import {
  ambiguousRows,
  linksHead,
  prefixRows,
  reportClaim,
  reportSummary,
  trayItems,
} from './linksModel';
import { PLANS, PROJECTS, fixtureModel, story } from './plansFixtures';

const links = [
  { projectId: 'h1', planId: 'p-harbour' },
  { projectId: 'l1', planId: 'p-lumen' },
];

describe('linksHead', () => {
  it('counts plans with no quotation', () => {
    const m = fixtureModel({ links });
    expect(linksHead(m, true).title).toBe('1 of 3 plans has no quotation');
  });

  it('says so when every plan has one', () => {
    const m = fixtureModel({
      links: [...links, { projectId: 'q1', planId: 'p-orchard' }],
    });
    expect(linksHead(m, true).title).toBe('Every plan has a quotation');
  });

  it('pluralises, and tells an editor how and a viewer why not', () => {
    const m = fixtureModel();
    expect(linksHead(m, true).title).toBe('3 of 3 plans have no quotation');
    expect(linksHead(m, true).note).toMatch(/Drag a quotation/);
    expect(linksHead(m, false).note).toMatch(/Read-only/);
  });

  it('has nothing to link without a plan export', () => {
    expect(linksHead(fixtureModel({ plans: null }), true).title).toBe('No plans to link yet');
  });
});

describe('trayItems', () => {
  const base = { projects: PROJECTS, plans: PLANS, selectedPlanId: 'p-harbour', query: '' };

  it('"Unlinked only" excludes every linked quotation and every archived one', () => {
    const t = trayItems({ ...base, planLinks: links, filter: 'unlinked' });
    expect(t.items.map((i) => i.project.id)).toEqual(['h2', 'q1']);
    expect(t.total).toBe(4);
    expect(t.unlinked).toBe(2);
  });

  it('"All" shows every non-archived project, linked or not', () => {
    const t = trayItems({ ...base, planLinks: links, filter: 'all' });
    expect(t.items.map((i) => i.project.id)).toEqual(['h1', 'h2', 'l1', 'q1']);
    expect(t.items.find((i) => i.project.id === 'h1')?.onSelected).toBe(true);
    expect(t.items.find((i) => i.project.id === 'l1')?.planNames).toEqual(['Lumen rollout']);
  });

  it('counts a link to a plan that left the export as linked', () => {
    const t = trayItems({
      ...base,
      planLinks: [{ projectId: 'q1', planId: 'gone' }],
      filter: 'unlinked',
    });
    expect(t.items.map((i) => i.project.id)).not.toContain('q1');
  });

  it('searches by name through the Demand finder', () => {
    const t = trayItems({ ...base, planLinks: [], filter: 'unlinked', query: ' LUMEN ' });
    expect(t.items.map((i) => i.project.id)).toEqual(['l1']);
  });
});

describe('the hero', () => {
  it('asks for a DevOps extract when there is none', () => {
    const m = fixtureModel({ items: null });
    expect(heroClaim(m)).toBe('The burn needs a DevOps extract.');
    expect(heroFigures(m)[0]?.value).toBe('—');
  });

  it('says nothing matches when no quotation carries the work', () => {
    const m = fixtureModel({ plans: null, items: [story('s1', ['No such project'], 5)] });
    expect(heroClaim(m)).toBe('No quotation matches the DevOps work yet.');
  });

  it('is the all-clear without a plan export when every backlog fits its quote', () => {
    const m = fixtureModel({ plans: null, items: [story('s1', ['Harbour onboarding'], 5)] });
    expect(heroClaim(m)).toBe("Every project's DevOps backlog fits its quotation.");
  });

  it('names the worst group when its backlog passes its quote', () => {
    const m = fixtureModel({
      items: [story('s1', ['Lumen analytics'], 50)],
      links: [{ projectId: 'l1', planId: 'p-lumen' }],
      md: { l1: 10 },
    });
    expect(heroClaim(m)).toBe(
      "Lumen analytics's DevOps backlog is 40 man-\u2060days past its quotation.",
    );
    expect(heroLede(m)?.split(/(?<=\.)\s/).length).toBeLessThanOrEqual(2);
    expect(heroFigures(m)[2]?.negative).toBe(true);
  });

  it('is the all-clear only when a project is read and none is over quote', () => {
    const m = fixtureModel({
      items: [story('s1', ['Lumen analytics'], 10)],
      links: [{ projectId: 'l1', planId: 'p-lumen' }],
    });
    expect(heroClaim(m)).toBe("Every project's DevOps backlog fits its quotation.");
    expect(heroEyebrow(m)).toMatch(/1 project · 3 plans · DevOps /);
  });

  it('dates both imports and names their files', () => {
    const lines = importLines(fixtureModel({ items: [] }));
    expect(lines.map((l) => l.source)).toEqual(['plans.html', 'extract.csv']);
    expect(lines[0]?.date).toMatch(/3 Dec 2026/);
    expect(importLines(fixtureModel({ plans: null, items: null })).map((l) => l.date)).toEqual([
      null,
      null,
    ]);
  });
});

describe('the matching report', () => {
  it('says nothing can be matched without an extract', () => {
    const m = fixtureModel({ items: null });
    expect(reportSummary(m)).toBeNull();
    expect(reportClaim(m).claim).toMatch(/DevOps extract/);
  });

  it('counts each unmatched story once and sums its man-days', () => {
    const m = fixtureModel({
      items: [
        story('a', ['mystery', 'other'], 7),
        story('b', ['mystery'], 3),
        story('c', ['Harbour onboarding'], 5),
      ],
    });
    expect(reportSummary(m)).toMatchObject({ unmatchedStories: 2, unmatchedMD: 10 });
    expect(reportClaim(m).claim).toBe('2 stories match no project, 10 MD unattributed');
  });

  it('says every story matches when none is left over', () => {
    const m = fixtureModel({ items: [story('c', ['Harbour onboarding'], 5)] });
    expect(reportClaim(m).claim).toBe('Every story matches a project');
  });

  it('lists a prefix match with its project, and ambiguous stories with their names', () => {
    const m = fixtureModel({
      items: [
        story('p1', ['Lumen analytics Dashboards'], 4),
        story('amb', ['Harbour onboarding', 'Lumen analytics'], 6),
      ],
    });
    const rows = prefixRows(m);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Lumen analytics', count: 1 });
    const amb = ambiguousRows(m);
    expect(amb).toHaveLength(1);
    expect(amb[0]?.title).toBe('Story amb');
  });
});

describe('import messages', () => {
  it('has a sentence for every parse refusal, naming the column and never a value', () => {
    expect(importErrorMessage(new PlanImportError('not-a-plan-export'))).toMatch(
      /not a plan export/,
    );
    expect(importErrorMessage(new PlanImportError('unreadable-plan'))).toMatch(/could not be read/);
    expect(importErrorMessage(new PlanImportError('not-a-devops-extract'))).toMatch(/not a DevOps/);
    expect(importErrorMessage(new PlanImportError('missing-column', 'Effort'))).toMatch(/"Effort"/);
  });

  it('has a plain sentence for every upload failure', () => {
    const say = (code: ConstructorParameters<typeof PlanSourcesFailure>[0]) =>
      importErrorMessage(new PlanSourcesFailure(code, null, 'server words, never shown'));
    expect(say('forbidden')).toMatch(/Only editors/);
    expect(say('too-large')).toMatch(/2 MB/);
    expect(say('unauthenticated')).toMatch(/Sign in/);
    expect(say('invalid')).toMatch(/refused/);
    expect(say('unavailable')).toMatch(/unreachable/);
    expect(say('network')).toMatch(/did not reach/);
    expect(say('server')).toMatch(/could not store/);
    expect(say('server')).not.toMatch(/server words/);
  });

  it('turns a file that is not an export into an error result and never uploads it', async () => {
    let called = false;
    const result = await importFile('plan', new File(['<html></html>'], 'x.html'), async () => {
      called = true;
      return 'imported';
    });
    expect(result).toEqual({
      tone: 'error',
      message: expect.stringMatching(/not a plan export/),
    });
    expect(called).toBe(false);
  });

  it('reports imported and duplicate outcomes', async () => {
    const html = `<script id="app-data">${JSON.stringify({ projects: [] })}</script>`;
    const file = new File([html], 'plans.html');
    expect((await importFile('plan', file, async () => 'imported')).message).toMatch(
      /imported from plans\.html/,
    );
    expect(await importFile('plan', file, async () => 'duplicate')).toEqual({
      tone: 'info',
      message:
        'Plan export already imported with this content. It is dated today now; nothing else changed.',
    });
  });

  it('turns an upload failure into its sentence', async () => {
    const ok = `<script id="app-data">${JSON.stringify({ projects: [] })}</script>`;
    const result = await importFile('plan', new File([ok], 'p.html'), async () => {
      throw new PlanSourcesFailure('forbidden', 403, '');
    });
    expect(result.tone).toBe('error');
    expect(result.message).toMatch(/Only editors/);
  });
});
