// The user-preferences hook shares one cell per person: a date-format change made
// in one component reaches every other component that reads it, with no reload.

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useUserPrefs } from './useViewPrefs';
import type { PrefsStorage } from './viewPrefs';

function memoryStorage(): PrefsStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

describe('useUserPrefs', () => {
  it('shares one value between two callers for the same person', () => {
    const storage = memoryStorage();
    const a = renderHook(() => useUserPrefs('sub-a', storage));
    const b = renderHook(() => useUserPrefs('sub-a', storage));
    act(() => a.result.current.update({ dateFormat: 'iso' }));
    expect(b.result.current.prefs.dateFormat).toBe('iso');
  });

  it('keeps two people apart', () => {
    const storage = memoryStorage();
    const a = renderHook(() => useUserPrefs('sub-a', storage));
    const b = renderHook(() => useUserPrefs('sub-b', storage));
    act(() => a.result.current.update({ dateFormat: 'iso' }));
    expect(b.result.current.prefs.dateFormat).not.toBe('iso');
  });

  it('persists the portfolio mode and reads it back after a remount (RQ-0019)', () => {
    const storage = memoryStorage();
    const a = renderHook(() => useUserPrefs('sub-m', storage));
    expect(a.result.current.prefs.portfolioMode).toBe('hierarchy');
    act(() => a.result.current.update({ portfolioMode: 'tabular' }));
    a.unmount();
    const b = renderHook(() => useUserPrefs('sub-m', storage));
    expect(b.result.current.prefs.portfolioMode).toBe('tabular');
  });

  it('keeps a choice made before the sub is known and saves it once it arrives', () => {
    const storage = memoryStorage();
    const h = renderHook(({ sub }) => useUserPrefs(sub, storage), {
      initialProps: { sub: '' },
    });
    act(() => h.result.current.update({ portfolioMode: 'tabular' }));
    expect(h.result.current.prefs.portfolioMode).toBe('tabular');
    h.rerender({ sub: 'sub-late' });
    expect(h.result.current.prefs.portfolioMode).toBe('tabular');
    h.unmount();
    const again = renderHook(() => useUserPrefs('sub-late', storage));
    expect(again.result.current.prefs.portfolioMode).toBe('tabular');
  });
});
