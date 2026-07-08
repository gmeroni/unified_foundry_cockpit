import { describe, expect, it } from 'vitest';
import { parseAndMigrate } from './persistence';
import { seedState } from './seed';

describe('parseAndMigrate', () => {
  it('round-trips exportable seed data', () => {
    const data = seedState();
    const text = JSON.stringify(data);
    const result = parseAndMigrate(text);

    expect(result.ok).toBe(true);
    expect(result.data!.resources).toHaveLength(12);
    expect(result.data!.projects).toHaveLength(8);
    expect(result.data!.sows).toHaveLength(2);
  });

  it('rejects a bad-shape object with errors', () => {
    const result = parseAndMigrate(JSON.stringify({ hello: 'world' }));

    expect(result.ok).toBe(false);
    expect(result.errors && result.errors.length).toBeGreaterThan(0);
    expect(result.data).toBeUndefined();
  });

  it('rejects non-JSON text', () => {
    const result = parseAndMigrate('{ not json');
    expect(result.ok).toBe(false);
    expect(result.errors && result.errors.length).toBeGreaterThan(0);
  });
});
