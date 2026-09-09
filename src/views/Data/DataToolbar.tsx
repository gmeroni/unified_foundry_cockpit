// Dataset toolbar: export the full AppState as JSON, import a previously
// exported (or hand-authored) file, or reset back to the seed dataset.

import { useRef, useState, type ChangeEvent } from 'react';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import { exportJson, importJsonFile } from '@/state/persistence';
import { Button, ConfirmDialog, useToast } from '@/components/ui';

export function DataToolbar() {
  const data = useData();
  const replaceAll = useStore((s) => s.replaceAll);
  const resetToSeed = useStore((s) => s.resetToSeed);
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleExport = () => {
    exportJson(data);
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const result = await importJsonFile(file);
    if (result.ok && result.data) {
      replaceAll(result.data);
      toast.show('Data imported.', 'success');
    } else {
      toast.show((result.errors ?? ['Import failed.']).join('; '), 'error');
    }
  };

  const handleReset = () => {
    resetToSeed();
    setConfirmReset(false);
    toast.show('Data reset to seed.', 'success');
  };

  return (
    <section className="card glass data-panel">
      <h2 className="data-panel__heading">Dataset</h2>
      <p className="data-panel__hint">
        Export a backup, import a previously exported file, or reset everything to the seed dataset.
      </p>
      {/*
        ONE state, not two. The second arm said "This browser only (localStorage)
        — no server detected", and it can no longer render: without a readable
        store there is no app to show it in (app/boot-gate.tsx renders an error
        instead). It also named `data/cockpit.db`, which stopped being the store
        two phases ago.

        Deliberately silent about WHICH Postgres — Neon when DATABASE_URL is set,
        an embedded PGlite store otherwise. Every guarantee claimed below is true
        of both, and the reader is a delivery lead, not the person who chose the
        vendor.

        `--file` is a vestigial name — the base class is amber for the arm that no
        longer exists and this modifier turns it green. Both classes stay so the
        dot renders exactly as it does today: this phase has to prove the
        stylesheet came through unchanged, and that proof is worth more than the
        name. Fold it into the next stylesheet change.
      */}
      <p className="data-panel__hint data-storage">
        <span className="data-storage__dot data-storage__dot--file" aria-hidden="true" />
        <strong>Saved to the shared project store</strong> — not to this browser. Every window sees
        the same numbers, two people editing at once cannot overwrite each other, and clearing
        browser data loses nothing.
      </p>
      <div className="data-toolbar__actions">
        <Button variant="subtle" onClick={handleExport}>
          Export JSON
        </Button>
        <Button variant="subtle" onClick={handleImportClick}>
          Import JSON
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          className="data-toolbar__file-input"
          onChange={(e) => {
            void handleFileChange(e);
          }}
        />
        <Button variant="danger" onClick={() => setConfirmReset(true)}>
          Reset to seed
        </Button>
      </div>
      <ConfirmDialog
        open={confirmReset}
        title="Reset to seed"
        message="This replaces all current data with the seed dataset. This cannot be undone."
        confirmLabel="Reset"
        danger
        onConfirm={handleReset}
        onCancel={() => setConfirmReset(false)}
      />
    </section>
  );
}

export default DataToolbar;
