// ProjectDescriptionDialog — a small popup to read/edit a project's free-text
// description. Local draft is seeded from the project on open and committed to
// the store (updateProject) only on Save, so Cancel/Escape discards edits.

import { useEffect, useId, useRef, useState } from 'react';
import type { Project } from '@/domain/types';
import { Button, Modal } from '@/components/ui';
import { useStore } from '@/state/store';

export interface ProjectDescriptionDialogProps {
  project: Project;
  open: boolean;
  onClose: () => void;
}

// 600 was a one-liner's budget. A description now carries the proposal summary
// for the estimate -- scope, envelope, what the money does not fund -- which is
// a few paragraphs, not a sentence. The column is `text` (db/schema.sql:176) and
// the wire only asserts `string`, so nothing below the UI has to move with this.
const MAX_LEN = 2400;

export function ProjectDescriptionDialog({
  project,
  open,
  onClose,
}: ProjectDescriptionDialogProps) {
  const updateProject = useStore((s) => s.updateProject);
  const [draft, setDraft] = useState(project.description);
  // Characters the browser threw away on the last paste. `maxLength` does not
  // reject an over-long paste, it TRUNCATES it and says nothing -- which is how
  // two live descriptions ended mid-word at exactly the old 600-char cap, one of
  // them on "Anything beyond the migr". Raising the cap moved that cliff; this
  // is what fences it.
  const [dropped, setDropped] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // The counter is the only place the remaining budget is stated, so the
  // textarea points at it with aria-describedby rather than leaving it visual.
  const countId = useId();

  // The draft starts from the project because the parent mounts this dialog
  // only while it is open. This effect does one job: move focus.
  //
  // `project.description` IS NOT A DEPENDENCY, deliberately. It is not read
  // below, and leaving it in made a store update that lands while the dialog is
  // open re-fire this -- yanking focus back and slamming the caret to the end of
  // the draft. Harmless on a one-line description; with fourteen rows of
  // paragraphs it throws the writer out of the sentence they were in. Reachable:
  // descriptions can also change from outside the UI (a direct database write).
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => cancelAnimationFrame(id);
  }, [open]);

  const trimmed = draft.trim();
  const dirty = trimmed !== project.description.trim();

  const onSave = () => {
    if (dirty) updateProject(project.id, { description: trimmed });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Project description"
      className="desc-dialog-modal"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={onSave} disabled={!dirty}>
            Save
          </Button>
        </>
      }
    >
      <div className="desc-dialog">
        <p className="desc-dialog__lead">
          A short note on what <strong>{project.name}</strong> covers — shown to anyone reviewing
          the estimate.
        </p>
        <textarea
          ref={textareaRef}
          className="desc-dialog__input"
          value={draft}
          maxLength={MAX_LEN}
          rows={14}
          placeholder="Describe the project's scope, goal, or context…"
          aria-label={`Description for ${project.name}`}
          aria-describedby={countId}
          // Measured BEFORE the browser applies the paste, because afterwards
          // the dropped characters are unrecoverable -- `onChange` sees only the
          // truncated result and cannot tell it from a deliberate edit.
          onPaste={(e) => {
            const el = e.currentTarget;
            const incoming = e.clipboardData.getData('text');
            const replacing = el.selectionEnd - el.selectionStart;
            const next = draft.length - replacing + incoming.length;
            setDropped(next > MAX_LEN ? next - MAX_LEN : 0);
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            // Clears once there is room again, so the warning tracks the draft
            // rather than lingering after the writer has made space.
            if (e.target.value.length < MAX_LEN) setDropped(0);
          }}
          onKeyDown={(e) => {
            // Cmd/Ctrl+Enter saves without reaching for the mouse.
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              onSave();
            }
          }}
        />
        <p
          id={countId}
          className={
            draft.length >= MAX_LEN
              ? 'desc-dialog__count desc-dialog__count--full num'
              : draft.length >= MAX_LEN * 0.9
                ? 'desc-dialog__count desc-dialog__count--near num'
                : 'desc-dialog__count num'
          }
        >
          {draft.length}/{MAX_LEN}
        </p>
        {/* Polite rather than assertive: the writer is mid-paste, not mid-error,
            and the text is still on their clipboard. */}
        <p className="desc-dialog__dropped" role="status" aria-live="polite">
          {dropped > 0
            ? `${dropped.toLocaleString('en-IE')} characters did not fit and were dropped — the limit is ${MAX_LEN.toLocaleString('en-IE')}.`
            : ''}
        </p>
      </div>
    </Modal>
  );
}

export default ProjectDescriptionDialog;
