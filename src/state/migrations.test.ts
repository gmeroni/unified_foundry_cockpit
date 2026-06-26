import { CURRENT_SCHEMA_VERSION } from '../domain/defaults';
import { seedState } from '../domain/defaults';
import { migrate } from './migrations';

describe('migrate', () => {
  it('round-trips a current-version, valid state', () => {
    const state = seedState();
    const res = migrate(state);
    expect(res.ok).toBe(true);
    expect(res.data?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(res.data).toEqual(state);
  });

  it('refuses a newer schemaVersion', () => {
    const state = seedState() as unknown as Record<string, unknown>;
    state.schemaVersion = CURRENT_SCHEMA_VERSION + 1;
    const res = migrate(state);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('newer version');
  });

  it('refuses a malformed object', () => {
    const res = migrate({ schemaVersion: CURRENT_SCHEMA_VERSION, skillProfiles: 'x' });
    expect(res.ok).toBe(false);
    expect(typeof res.error).toBe('string');
  });

  it('refuses a non-object', () => {
    expect(migrate(null).ok).toBe(false);
    expect(migrate('nope').ok).toBe(false);
  });

  it('refuses state without a numeric schemaVersion', () => {
    const res = migrate({ skillProfiles: [] });
    expect(res.ok).toBe(false);
  });
});
