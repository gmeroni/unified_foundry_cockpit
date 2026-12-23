'use client';

// One name dialog for New project plan, Rename and Duplicate (design.md §11.7): a name
// field, optional extra controls, the primary action and Cancel.
//
// A FORM, so Enter submits and an IME's composing Enter does not (the browser's
// implicit submission skips a composition keydown). The name is trimmed and an
// empty one refused with the module's sentence ("Every row needs a name" is for
// rows; a board gets "Every board needs a name.").
//
// MOUNTED ONLY WHILE OPEN, by the caller, so the draft starts from `initial` each
// time without an effect that copies props into state.

import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Button, Field, Modal } from '@/components/ui';
import { useFocusOnMount } from '../hooks/useFocusOnMount';

export interface BoardNameDialogProps {
  title: string;
  initial: string;
  submitLabel: string;
  /** Extra controls under the name (the duplicate dialog's scope choice). */
  children?: ReactNode;
  busy?: boolean;
  error?: string | null;
  onSubmit(name: string): void;
  onClose(): void;
}

export function BoardNameDialog({
  title,
  initial,
  submitLabel,
  children,
  busy = false,
  error = null,
  onSubmit,
  onClose,
}: BoardNameDialogProps) {
  const [name, setName] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useFocusOnMount(input);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed === '') {
      setProblem('Every board needs a name.');
      return;
    }
    setProblem(null);
    onSubmit(trimmed);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="tl-board-name-form" loading={busy}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id="tl-board-name-form" className="tl-root tl-form" onSubmit={submit}>
        <Field
          label="Name"
          value={name}
          ref={input}
          block
          onChange={(e) => setName(e.target.value)}
          error={problem ?? error ?? undefined}
        />
        {children}
      </form>
    </Modal>
  );
}
