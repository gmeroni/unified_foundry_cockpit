// Dataset toolbar: export the full AppState as JSON, import a previously
// exported (or hand-authored) file, or reset back to the seed dataset.

import { useRef, useState, type ChangeEvent } from 'react';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import { exportJson, importJsonFile, isServerBacked } from '@/state/persistence';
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

  const serverBacked = isServerBacked();

  return (
    <section className="card glass data-panel">
      <h2 className="data-panel__heading">Dataset</h2>
      <p className="data-panel__hint">
        Export a backup, import a previously exported file, or reset everything to the seed dataset.
      </p>
      <p className="data-panel__hint data-storage">
        <span
          className={'data-storage__dot' + (serverBacked ? ' data-storage__dot--file' : '')}
          aria-hidden="true"
        />
        {serverBacked ? (
          <>
            <strong>Saved to the project database</strong> — <code>data/cockpit.db</code>. Shared
            across every browser on this dev server, safe to edit from two windows at once, and
            survives clearing browser data.
          </>
        ) : (
          <>
            <strong>This browser only</strong> (localStorage) — no server detected. Run the app via
            the dev server to persist to the project folder.
          </>
        )}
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
