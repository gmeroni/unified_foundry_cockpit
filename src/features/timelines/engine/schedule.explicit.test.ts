// The whole of schedule.test.ts again, with every link carrying an EXPLICIT
// strictness equal to the board mode instead of null (follow the board). The two
// spellings of the same board must cascade identically.

import { vi } from 'vitest';

vi.mock('./schedule', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./schedule')>();
  return {
    ...actual,
    cascade: (input: Parameters<typeof actual.cascade>[0]) =>
      actual.cascade({
        ...input,
        deps: input.deps.map((d) => ({
          ...d,
          strictness: input.mode === 'none' ? null : input.mode,
        })),
      }),
  };
});

import './schedule.test';
