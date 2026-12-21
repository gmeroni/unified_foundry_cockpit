// The vocabulary of panelState.tsx that is not a component: the storage key, the
// tolerant parser for what it holds, and the context a Panel reads. Apart from
// the provider so the provider file exports only components.

import { createContext, useContext } from 'react';
import { PANELS, type PanelId } from './dataModel';

export const PANELS_STORAGE_KEY = 'data:panels';

const IDS: ReadonlyArray<string> = PANELS.map((p) => p.id);

/** The open ids out of whatever the storage held: known ids, once each, in page order. */
export function parseOpen(raw: string | null): PanelId[] {
  if (raw == null) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const keep = new Set(value.filter(isPanelId));
  return PANELS.map((p) => p.id).filter((id) => keep.has(id));
}

export function isPanelId(v: unknown): v is PanelId {
  return typeof v === 'string' && IDS.includes(v);
}

export interface PanelsApi {
  isOpen: (id: string) => boolean;
  toggle: (id: PanelId) => void;
  expandAll: () => void;
  collapseAll: () => void;
  summaries: Record<PanelId, string>;
}

export const PanelsContext = createContext<PanelsApi | null>(null);

/** Null outside a provider: the panel is then a plain, always-open section. */
export function usePanels(): PanelsApi | null {
  return useContext(PanelsContext);
}
