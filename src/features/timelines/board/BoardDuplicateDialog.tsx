'use client';

// "Duplicate “{name}”" from the board menu (design.md §11.7): a name, Groups only
// or Groups and items, what to clear on the copy (dates, owners, progress; all off
// by default) and the note on what a copy leaves out. It posts to
// POST /api/timelines/boards with `from` and opens the copy.
//
// Mounted open only. The Home list has the same dialog on its own state; this one
// is the board page's, because the board page has no list to reload.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BoardNameDialog } from '../home/BoardNameDialog';
import { DuplicateOptions } from '../home/DuplicateOptions';
import { DEFAULT_DUPLICATE, duplicateFrom } from '../home/duplicateChoice';
import type { DuplicateChoice } from '../home/duplicateChoice';
import { newOpId, postJson } from '../hooks/postJson';
import type { TlBoard } from '@/domain/timelines';

export interface BoardDuplicateDialogProps {
  boardId: string;
  name: string;
  onClose(): void;
}

export function BoardDuplicateDialog({ boardId, name, onClose }: BoardDuplicateDialogProps) {
  const router = useRouter();
  const [choice, setChoice] = useState<DuplicateChoice>(DEFAULT_DUPLICATE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (copyName: string) => {
    setBusy(true);
    setError(null);
    const r = await postJson<{ board: TlBoard }>('/api/timelines/boards', {
      opId: newOpId(),
      name: copyName,
      from: duplicateFrom(boardId, choice),
    });
    if (!r.ok) {
      setBusy(false);
      setError(r.message);
      return;
    }
    onClose();
    router.push(`/timelines/${encodeURIComponent(r.value.board.id)}`);
  };

  return (
    <BoardNameDialog
      title={`Duplicate \u201c${name}\u201d`}
      initial={`${name} (copy)`}
      submitLabel="Duplicate board"
      busy={busy}
      error={error}
      onSubmit={(n) => void submit(n)}
      onClose={onClose}
    >
      <DuplicateOptions value={choice} onChange={setChoice} />
    </BoardNameDialog>
  );
}
