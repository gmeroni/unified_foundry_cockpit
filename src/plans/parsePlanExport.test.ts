import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PlanExport, PlanTask } from '@/domain/plan';
import { PlanImportError } from './errors';
import { parsePlanExport } from './parsePlanExport';

const FIXTURE = readFileSync(
  fileURLToPath(new URL('./__fixtures__/plan-export.html', import.meta.url)),
  'utf8',
);

/** Wraps a JSON value the way the planning tool does. */
const wrap = (json: string) =>
  `<!doctype html><html><body><script id="app-data" type="application/json">${json}</script></body></html>`;

const taskOf = (plan: PlanExport, id: string): PlanTask => {
  for (const p of plan.projects) {
    const t = p.tasks.find((x) => x.id === id);
    if (t) return t;
  }
  throw new Error(`no task ${id}`);
};

const refusalCode = (html: string): string => {
  try {
    parsePlanExport(html);
  } catch (e) {
    if (e instanceof PlanImportError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal');
};

const plan = parsePlanExport(FIXTURE);

describe('parsePlanExport: shape', () => {
  it('reads kind, savedAt and rev', () => {
    expect(plan.kind).toBe('plan');
    expect(plan.savedAt).toBe('2026-11-17T11:54:26.017Z');
    expect(plan.rev).toBe(5);
  });

  it('keeps the projects and their task counts, including a project with no tasks', () => {
    expect(plan.projects.map((p) => p.name)).toEqual(['Harbour Intake', 'Data Lake', 'Lumen']);
    expect(plan.projects.map((p) => p.tasks.length)).toEqual([8, 0, 2]);
    expect(plan.projects.reduce((n, p) => n + p.tasks.length, 0)).toBe(10);
  });

  it('maps planClosed to closed', () => {
    expect(plan.projects.map((p) => p.closed)).toEqual([false, true, false]);
  });

  it('trims plan ids and drops a plan with none or a repeated one', () => {
    const r = parsePlanExport(
      wrap(
        '{"projects":[{"id":" a ","name":"A","tasks":[]},{"id":"","name":"B","tasks":[]},{"id":"a","name":"C","tasks":[]}]}',
      ),
    );
    expect(r.projects.map((p) => [p.id, p.name])).toEqual([['a', 'A']]);
  });

  it('returns null savedAt and rev when the tool omits them', () => {
    const r = parsePlanExport(wrap('{"projects":[]}'));
    expect(r).toEqual({ kind: 'plan', savedAt: null, rev: null, projects: [] });
  });
});

describe('parsePlanExport: leaf flags', () => {
  it('marks a task leaf when the next task is not deeper, and the last task always', () => {
    const leaves = plan.projects.flatMap((p) => p.tasks.filter((t) => t.leaf).map((t) => t.id));
    expect(leaves).toEqual(['t3', 't5', 't7', 't8', 'g2']);
    expect(taskOf(plan, 't1').leaf).toBe(false);
    expect(taskOf(plan, 't2').leaf).toBe(false);
    expect(taskOf(plan, 't4').leaf).toBe(false);
    expect(taskOf(plan, 'g1').leaf).toBe(false);
  });
});

describe('parsePlanExport: status map', () => {
  it('maps the four Italian states and falls back to not-started', () => {
    expect(taskOf(plan, 't1').status).toBe('done'); // Completato
    expect(taskOf(plan, 't4').status).toBe('in-progress'); // In corso
    expect(taskOf(plan, 't5').status).toBe('not-started'); // Da avviare
    expect(taskOf(plan, 't6').status).toBe('on-hold'); // On hold
    expect(taskOf(plan, 't7').status).toBe('not-started'); // Sospeso, unknown
  });
});

describe('parsePlanExport: dates, deps, levels, pct', () => {
  it('keeps valid ISO dates and nulls empty or impossible ones', () => {
    expect(taskOf(plan, 't1').start).toBe('2026-01-05');
    expect(taskOf(plan, 't2').start).toBeNull(); // empty start
    expect(taskOf(plan, 't2').end).toBe('2026-01-30');
    expect(taskOf(plan, 't8').start).toBeNull(); // 2026-13-01
  });

  it('keeps deps as a string array, and [] when absent', () => {
    expect(taskOf(plan, 't5').deps).toEqual(['t4', 't3']);
    expect(taskOf(plan, 'g1').deps).toEqual([]);
  });

  it('clamps level to 1..3 with 1 as the default', () => {
    expect(taskOf(plan, 't7').level).toBe(3); // 9
    expect(taskOf(plan, 't8').level).toBe(1); // 0
    expect(taskOf(plan, 't3').level).toBe(3);
  });

  it('clamps pct to 0..100 and turns NaN or missing into 0', () => {
    expect(taskOf(plan, 't5').pct).toBe(100); // 150
    expect(taskOf(plan, 't6').pct).toBe(0); // -5
    expect(taskOf(plan, 't7').pct).toBe(0); // "abc"
    expect(taskOf(plan, 't8').pct).toBe(0); // null
    expect(taskOf(plan, 't4').pct).toBe(45);
  });

  it('unescapes <\\/ in strings', () => {
    expect(taskOf(plan, 't3').name).toBe('Transcripts </em>');
  });
});

describe('parsePlanExport: what is dropped', () => {
  it('keeps no owner emails, ADO snapshots, contacts or tags', () => {
    expect(JSON.stringify(plan)).not.toContain('@');
    const task = taskOf(plan, 't1');
    for (const key of ['co', 'email', 'full', 'ado', 'tags', 'sp', 'collapsed', 'num']) {
      expect(task).not.toHaveProperty(key);
    }
    expect(plan.projects[0]).not.toHaveProperty('ado');
    // No people at all: the owner and lead labels are blanked, not kept.
    expect(plan.projects.every((p) => p.lead === '')).toBe(true);
    expect(plan.projects.flatMap((p) => p.tasks).every((t) => t.owner === '')).toBe(true);
    expect(JSON.stringify(plan)).not.toMatch(/\bAda\b|\bBo\b/);
  });

  it('drops the owners list and every other top-level key', () => {
    expect(Object.keys(plan).sort()).toEqual(['kind', 'projects', 'rev', 'savedAt']);
  });
});

describe('parsePlanExport: refusals', () => {
  it('refuses HTML with no app-data block', () => {
    expect(refusalCode('<html><body><p>hello</p></body></html>')).toBe('not-a-plan-export');
  });

  it('refuses a block that is not JSON, without echoing its content', () => {
    const html = wrap('{ not json SECRET-TEXT');
    expect(refusalCode(html)).toBe('unreadable-plan');
    try {
      parsePlanExport(html);
    } catch (e) {
      expect(String((e as Error).message)).not.toContain('SECRET-TEXT');
    }
  });

  it('refuses JSON whose projects is not an array', () => {
    expect(refusalCode(wrap('{"projects":{}}'))).toBe('unreadable-plan');
    expect(refusalCode(wrap('{"rev":1}'))).toBe('unreadable-plan');
    expect(refusalCode(wrap('[]'))).toBe('unreadable-plan');
  });
});
