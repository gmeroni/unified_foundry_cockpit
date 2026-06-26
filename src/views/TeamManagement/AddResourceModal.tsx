import { useState } from 'react';
import { Button, Modal } from '../../components/ui';
import type { ResourceClass, SkillProfile } from '../../domain/types';

export interface AddResourceDraft {
  name: string;
  skillProfileId: string;
  resourceClass: ResourceClass;
}

export interface AddResourceModalProps {
  open: boolean;
  skillProfiles: SkillProfile[];
  onClose: () => void;
  onSubmit: (draft: AddResourceDraft) => void;
}

const CLASSES: ResourceClass[] = ['Baseline', 'Flex'];

export function AddResourceModal({
  open,
  skillProfiles,
  onClose,
  onSubmit,
}: AddResourceModalProps) {
  const [name, setName] = useState('');
  const [skillProfileId, setSkillProfileId] = useState('');
  const [resourceClass, setResourceClass] = useState<ResourceClass>('Baseline');

  const firstProfileId = skillProfiles[0]?.id ?? '';
  const effectiveProfileId = skillProfileId || firstProfileId;
  const canSubmit = name.trim() !== '' && effectiveProfileId !== '';

  const reset = () => {
    setName('');
    setSkillProfileId('');
    setResourceClass('Baseline');
  };

  const close = () => {
    reset();
    onClose();
  };

  const submit = () => {
    if (!canSubmit) return;
    onSubmit({
      name: name.trim(),
      skillProfileId: effectiveProfileId,
      resourceClass,
    });
    reset();
  };

  return (
    <Modal
      open={open}
      title="Add resource"
      onClose={close}
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={!canSubmit}>
            Add resource
          </Button>
        </>
      }
    >
      <form
        className="tm-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label className="tm-field">
          <span className="tm-field__label">Name</span>
          <input
            className="tm-input"
            type="text"
            value={name}
            autoFocus
            placeholder="e.g. Jordan Lee"
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <label className="tm-field">
          <span className="tm-field__label">Skill profile</span>
          <select
            className="tm-input"
            value={effectiveProfileId}
            onChange={(e) => setSkillProfileId(e.target.value)}
          >
            {skillProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="tm-field">
          <span className="tm-field__label">Class</span>
          <select
            className="tm-input"
            value={resourceClass}
            onChange={(e) => setResourceClass(e.target.value as ResourceClass)}
          >
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        {/* Submit on Enter without an extra visible button inside the form. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

export default AddResourceModal;
