'use client';

// The Import control: one button that opens a dialog holding the drop zone(s):
// the DevOps extract, and the plan export too while planning is on
// (plansFeatures.ts). A dialog and not a menu: each zone is a drop target with a
// file picker, and a menu item cannot hold either. Editors only -- the hero does not render this
// for a viewer, and POST /api/plans refuses one regardless.

import { useState } from 'react';
import type { NameRef, TagRule } from '@/domain/plan';
import { Button, Modal } from '@/components/ui';
import type { PlanSourcesState } from '@/state/planSources';
import { ImportDrop } from './ImportDrop';
import { PLANNING_ENABLED } from './plansFeatures';

export interface ImportMenuProps {
  importSource: PlanSourcesState['importSource'];
  names: readonly NameRef[];
  rules?: readonly TagRule[];
  /** Offer the plan export too. Defaults to the build's flag. */
  planning?: boolean;
}

export function ImportMenu({
  importSource,
  names,
  rules = [],
  planning = PLANNING_ENABLED,
}: ImportMenuProps) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Button variant="primary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Import
      </Button>
      <Modal
        open={open}
        onClose={close}
        title={planning ? 'Import plans or DevOps work' : 'Import DevOps work'}
        className="pl-import"
        footer={
          <Button variant="ghost" onClick={close}>
            Close
          </Button>
        }
      >
        {open ? (
          <div className="pl-drops">
            {planning && (
              <ImportDrop
                kind="plan"
                importSource={importSource}
                names={names}
                rules={rules}
                onDone={close}
              />
            )}
            <ImportDrop
              kind="devops"
              importSource={importSource}
              names={names}
              rules={rules}
              onDone={close}
            />
          </div>
        ) : null}
      </Modal>
    </>
  );
}
