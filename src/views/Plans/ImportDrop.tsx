'use client';

// One drop zone: a file of one kind, dropped or chosen, read, parsed, uploaded.
// Shared by the Import menu and the empty state so the two cannot drift.
//
// THE CHOOSE BUTTON IS A <label> AROUND THE REAL FILE INPUT. A hidden input
// behind a styled button needs a click proxy, and the proxy is where keyboard
// support goes missing. Here the input itself takes focus and Enter / Space
// open the picker natively; `:focus-within` on the label draws the ring.
//
// THE OUTCOME IS A TOAST, not inline text: the zone sits in a dialog that
// closes on success, and a message inside it would go with it.

import { useState, type ChangeEvent, type DragEvent } from 'react';
import type { SourceKind } from '@/domain/plan';
import { useToast } from '@/components/ui';
import type { PlanSourcesState } from '@/state/planSources';
import { IMPORT_COPY, importFile } from './importModel';

export interface ImportDropProps {
  kind: SourceKind;
  importSource: PlanSourcesState['importSource'];
  /** Called after a file was imported or found to be a duplicate. */
  onDone?: () => void;
}

function UploadIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <path
        d="M16 22V6M9 13l7-7 7 7M5 26h22"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ImportDrop({ kind, importSource, onDone }: ImportDropProps) {
  const copy = IMPORT_COPY[kind];
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const run = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    const result = await importFile(kind, file, importSource);
    setBusy(false);
    toast.show(result.message, result.tone);
    if (result.tone !== 'error') onDone?.();
  };

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Cleared so choosing the same file again (after fixing it) still fires.
    e.target.value = '';
    void run(file);
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (busy) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setOver(true);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    void run(e.dataTransfer?.files?.[0]);
  };

  return (
    <div
      className={`pl-drop${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
      data-kind={kind}
      aria-busy={busy || undefined}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      <UploadIcon />
      <h3 className="pl-drop__t">{copy.title}</h3>
      <p className="pl-drop__d">{copy.says}</p>
      <span className="pl-drop__or">
        {busy ? 'Importing…' : over ? 'Drop to import' : 'Drop the file here, or'}
      </span>
      <label
        className="ui-btn ui-btn--secondary ui-btn--sm pl-pick"
        aria-disabled={busy || undefined}
      >
        <input
          className="pl-pick__input"
          type="file"
          accept={copy.accept}
          aria-label={copy.inputLabel}
          disabled={busy}
          onChange={onChange}
        />
        <span aria-hidden="true">Choose a file</span>
      </label>
    </div>
  );
}
