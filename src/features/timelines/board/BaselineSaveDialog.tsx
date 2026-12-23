'use client';

// "Save baseline…" (design.md §11.3): a name, the one-sentence explanation of what
// a baseline keeps, Save and Cancel. A Modal rather than the design's popover: the
// toolbar's baseline control is a native select, whose menu is not a place a popover
// can anchor to, and the action is rare and deliberate enough to earn the pause.
//
// Mounted open only; the draft starts from `defaultName` each time.

import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Button, Field, Modal } from '@/components/ui';
import type { CommandResult } from '@/features/timelines/state';
import { useFocusOnMount } from '../hooks/useFocusOnMount';

export interface BaselineSaveDialogProps {
  open: boolean;
  defaultName: string;
  onClose(): void;
  onSave(name: string): CommandResult;
}

function Form({ defaultName, onClose, onSave }: Omit<BaselineSaveDialogProps, 'open'>) {
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useFocusOnMount(input);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') return setError('A baseline needs a name.');
    const r = onSave(trimmed);
    if (!r.ok) setError(r.reason);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Save baseline"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="tl-baseline-form">
            Save baseline
          </Button>
        </>
      }
    >
      <form id="tl-baseline-form" className="tl-root tl-form" onSubmit={submit}>
        <Field
          label="Name"
          value={name}
          ref={input}
          block
          error={error ?? undefined}
          help="Saves today's start, end, effort, status and % for every row."
          onChange={(e) => setName(e.target.value)}
        />
      </form>
    </Modal>
  );
}

export function BaselineSaveDialog(props: BaselineSaveDialogProps) {
  return props.open ? <Form {...props} /> : null;
}
