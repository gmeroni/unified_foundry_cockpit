// ProjectDescriptionDialog — a small popup to read/edit a project's free-text
// description. Local draft is seeded from the project on open and committed to
// the store (updateProject) only on Save, so Cancel/Escape discards edits.

import { useEffect, useRef, useState } from 'react';
import type { Project } from '@/domain/types';
import { Button, Modal } from '@/components/ui';
import { useStore } from '@/state/store';
import './ProjectDescriptionDialog.css';

export interface ProjectDescriptionDialogProps {
  project: Project;
  open: boolean;
  onClose: () => void;
}

const MAX_LEN = 600;

export function ProjectDescriptionDialog({
  project,
  open,
  onClose,
}: ProjectDescriptionDialogProps) {
  const updateProject = useStore((s) => s.updateProject);
  const [draft, setDraft] = useState(project.description);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // The draft starts from the project because the parent mounts this dialog
  // only while it is open. This effect now does one job: move focus.
  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => cancelAnimationFrame(id);
  }, [open, project.description]);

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
      footer={
        <>
          <Button variant="subtle" size="sm" onClick={onClose}>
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
          rows={5}
          placeholder="Describe the project's scope, goal, or context…"
          aria-label={`Description for ${project.name}`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Cmd/Ctrl+Enter saves without reaching for the mouse.
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              onSave();
            }
          }}
        />
        <p className="desc-dialog__count num">
          {draft.length}/{MAX_LEN}
        </p>
      </div>
    </Modal>
  );
}

export default ProjectDescriptionDialog;
