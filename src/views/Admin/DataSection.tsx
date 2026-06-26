import { useRef, useState } from 'react';
import { Button, ConfirmDialog, useToast } from '../../components/ui';
import { useStore } from '../../state/store';
import { useData } from '../../state/hooks';
import {
  exportJson,
  importJsonFile,
  isFileSystemAccessSupported,
  openFromFile,
  saveToFile,
  type FileSystemFileHandle,
} from '../../state/persistence';

export default function DataSection() {
  const data = useData();
  const replaceAll = useStore((s) => s.replaceAll);
  const resetToSeed = useStore((s) => s.resetToSeed);
  const toast = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [confirmReset, setConfirmReset] = useState(false);
  const [boundHandle, setBoundHandle] = useState<FileSystemFileHandle | undefined>(undefined);

  const fsaSupported = isFileSystemAccessSupported();

  // ── Export / Import (always available) ──────────────────────────────────────

  const onExport = () => {
    exportJson(data);
    toast.show('Exported cockpit JSON.', 'success');
  };

  const onPickImport = () => {
    setImportErrors([]);
    fileInputRef.current?.click();
  };

  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!file) return;
    const result = await importJsonFile(file);
    if (result.ok && result.data) {
      replaceAll(result.data);
      setImportErrors([]);
      toast.show('Imported cockpit JSON.', 'success');
    } else {
      setImportErrors(result.errors ?? ['Import failed.']);
      toast.show('Import failed — see details below.', 'error', 5000);
    }
  };

  // ── File System Access (gated) ──────────────────────────────────────────────

  const onSaveToFile = async () => {
    const handle = await saveToFile(data, boundHandle);
    if (handle) {
      setBoundHandle(handle);
      toast.show('Saved to file.', 'success');
    } else {
      toast.show('Save cancelled.', 'warn');
    }
  };

  const onOpenFromFile = async () => {
    const result = await openFromFile();
    if (result) {
      replaceAll(result.data);
      setBoundHandle(result.handle);
      setImportErrors([]);
      toast.show('Opened file.', 'success');
    } else {
      toast.show('Open cancelled or file invalid.', 'warn');
    }
  };

  const fsaTip = fsaSupported
    ? undefined
    : 'Not supported in this browser — use Export / Import JSON instead.';

  return (
    <section className="admin-card" aria-labelledby="admin-data-title">
      <div className="admin-card__head">
        <h3 className="admin-card__title" id="admin-data-title">
          Data
        </h3>
        <p className="admin-card__hint">
          Back up or restore the entire cockpit. Import and Open replace all current data.
        </p>
      </div>

      <div className="admin-actions">
        <div className="admin-actions__group">
          <span className="admin-actions__grouplabel">Portable JSON</span>
          <div className="admin-actions__row">
            <Button onClick={onExport}>Export JSON</Button>
            <Button onClick={onPickImport}>Import JSON</Button>
          </div>
          <input
            ref={fileInputRef}
            className="admin-hidden-file"
            type="file"
            accept="application/json,.json"
            aria-label="Import JSON file"
            data-testid="admin-import-input"
            onChange={onImportFile}
          />
        </div>

        <div className="admin-actions__group">
          <span className="admin-actions__grouplabel">Local file</span>
          <div className="admin-actions__row">
            <Button onClick={onSaveToFile} disabled={!fsaSupported} title={fsaTip}>
              Save to file{boundHandle ? '' : '…'}
            </Button>
            <Button onClick={onOpenFromFile} disabled={!fsaSupported} title={fsaTip}>
              Open file…
            </Button>
          </div>
          {!fsaSupported && (
            <span className="admin-field__suffix">{fsaTip}</span>
          )}
        </div>

        <div className="admin-actions__group">
          <span className="admin-actions__grouplabel">Danger zone</span>
          <div className="admin-actions__row">
            <Button variant="danger" onClick={() => setConfirmReset(true)}>
              Reset to seed
            </Button>
          </div>
        </div>
      </div>

      {importErrors.length > 0 && (
        <div role="alert">
          <p className="admin-note">Import rejected — state unchanged:</p>
          <ul className="admin-errors">
            {importErrors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      <ConfirmDialog
        open={confirmReset}
        title="Reset to seed?"
        message="This replaces all current data with the seeded reference set. This cannot be undone."
        confirmLabel="Reset"
        destructive
        onConfirm={() => {
          resetToSeed();
          setConfirmReset(false);
          setImportErrors([]);
          setBoundHandle(undefined);
          toast.show('Reset to seed.', 'success');
        }}
        onCancel={() => setConfirmReset(false)}
      />
    </section>
  );
}
