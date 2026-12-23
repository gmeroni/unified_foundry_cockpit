'use client';

// One drop zone: a file of one kind, dropped or chosen, then REVIEWED, then
// stored. Shared by the Import menu and the empty state so the two cannot drift.
//
// TWO STEPS: idle -> reading -> review -> storing -> done. Reading cleans and
// matches the file and stores nothing; the zone then lists what was found
// (importModel's ReviewLine[]) and waits for "Store import" or "Choose another
// file". A failed read is a toast and the zone stays idle. A failed store is a
// toast and the zone stays in review, so the editor can retry. A 'warn' line
// is marked with a "Check" chip and visually-hidden text, never colour alone.
// Focus moves to the review heading when the review appears.
//
// THE CHOOSE BUTTON IS A <label> AROUND THE REAL FILE INPUT. A hidden input
// behind a styled button needs a click proxy, and the proxy is where keyboard
// support goes missing. Here the input itself takes focus and Enter / Space
// open the picker natively; `:focus-within` on the label draws the ring.
//
// THE OUTCOME IS A TOAST, not inline text: the zone sits in a dialog that
// closes on success, and a message inside it would go with it.

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import type { NameRef, TagRule } from '@/domain/plan';
import { Button, useToast } from '@/components/ui';
import type { PlanSourcesState } from '@/features/plans/state/planSources';
import {
  IMPORT_COPY,
  prepareImport,
  storeImport,
  type ImportKind,
  type PreparedImport,
} from './importModel';

export interface ImportDropProps {
  kind: ImportKind;
  importSource: PlanSourcesState['importSource'];
  /** The app's project names, for matching stories while reviewing. */
  names: readonly NameRef[];
  /** The tag rules in force, so the review matches as the page will. */
  rules?: readonly TagRule[];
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

export function ImportDrop({ kind, importSource, names, rules = [], onDone }: ImportDropProps) {
  const copy = IMPORT_COPY[kind];
  const toast = useToast();
  const [reading, setReading] = useState(false);
  const [storing, setStoring] = useState(false);
  const [prepared, setPrepared] = useState<PreparedImport | null>(null);
  const [over, setOver] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const busy = reading || storing;

  // The review replaces the picker, so focus would be lost with it.
  useEffect(() => {
    if (prepared) headingRef.current?.focus();
  }, [prepared]);

  const read = async (file: File | undefined) => {
    if (!file || busy) return;
    setReading(true);
    const outcome = await prepareImport(kind, file, names, rules);
    setReading(false);
    if (outcome.ok) {
      setPrepared(outcome.prepared);
    } else {
      toast.show(outcome.result.message, outcome.result.tone);
    }
  };

  const store = async () => {
    if (!prepared || busy) return;
    setStoring(true);
    const result = await storeImport(prepared, importSource);
    setStoring(false);
    toast.show(result.message, result.tone);
    if (result.tone === 'error') return;
    setPrepared(null);
    onDone?.();
  };

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Cleared so choosing the same file again (after fixing it) still fires.
    e.target.value = '';
    void read(file);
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
    void read(e.dataTransfer?.files?.[0]);
  };

  const zoneProps = {
    'data-kind': kind,
    'aria-busy': busy || undefined,
    onDragOver,
    onDragLeave: () => setOver(false),
    onDrop,
  };

  if (prepared) {
    return (
      <div
        className={`pl-drop pl-drop--review${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
        {...zoneProps}
      >
        <h3 className="pl-drop__t pl-review__h" tabIndex={-1} ref={headingRef}>
          Review the {copy.noun} before storing
        </h3>
        <p className="pl-review__file num">{prepared.sourceLabel}</p>
        <dl className="pl-review">
          {prepared.lines.map((line) => (
            <div
              className={`pl-review__line${line.tone === 'warn' ? ' pl-review__line--warn' : ''}`}
              key={line.key}
            >
              <dt className="pl-review__label">{line.label}</dt>
              <dd className="pl-review__value">
                {line.tone === 'warn' ? (
                  <>
                    <span className="pl-review__warn" aria-hidden="true">
                      Check
                    </span>
                    <span className="pl-review__sr">Needs a look: </span>
                  </>
                ) : null}
                {line.value}
              </dd>
            </div>
          ))}
        </dl>
        <div className="pl-review__actions">
          <Button variant="primary" size="sm" disabled={busy} onClick={() => void store()}>
            {storing ? 'Storing…' : 'Store import'}
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setPrepared(null)}>
            Choose another file
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={`pl-drop${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`} {...zoneProps}>
      <UploadIcon />
      <h3 className="pl-drop__t">{copy.title}</h3>
      <p className="pl-drop__d">{copy.says}</p>
      <span className="pl-drop__or">
        {reading ? 'Reading…' : over ? 'Drop to review' : 'Drop the file here, or'}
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
