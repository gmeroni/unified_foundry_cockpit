'use client';

// The Import control: one button that opens a dialog holding the two drop zones.
// A dialog and not a menu: each zone is a drop target with a file picker, and a
// menu item cannot hold either. Editors only -- the hero does not render this
// for a viewer, and POST /api/plans refuses one regardless.

import { useState } from 'react';
import type { NameRef } from '@/domain/plan';
import { Button, Modal } from '@/components/ui';
import type { PlanSourcesState } from '@/state/planSources';
import { ImportDrop } from './ImportDrop';

export interface ImportMenuProps {
  importSource: PlanSourcesState['importSource'];
  names: readonly NameRef[];
}

export function ImportMenu({ importSource, names }: ImportMenuProps) {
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
        title="Import plans or DevOps work"
        className="pl-import"
        footer={
          <Button variant="ghost" onClick={close}>
            Close
          </Button>
        }
      >
        {open ? (
          <div className="pl-drops">
            <ImportDrop kind="plan" importSource={importSource} names={names} onDone={close} />
            <ImportDrop kind="devops" importSource={importSource} names={names} onDone={close} />
          </div>
        ) : null}
      </Modal>
    </>
  );
}
