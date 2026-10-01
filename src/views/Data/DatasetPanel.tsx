// 05 · Dataset — export, import, reset, and the two facts about where this
// lives that nobody can discover from a button.
//
// WAS `DataToolbar.tsx`. A toolbar is a row of buttons; this is a panel with
// four statements in it, three of which are read-only values rather than
// controls: where the data is kept, that autosave is the only save, and how
// big the file you are about to download is.
//
// THE DESTRUCTIVE REGISTER IS OUTLINED AND NEVER FILLED — ui.css carries the
// argument, and DESIGN.md records that this register is an INVENTION: the
// marketing palette has none, so it borrows the deficit ink, which already
// means "a loss" everywhere else in the cockpit, and stays unfilled so it can
// never be mistaken for the one indigo pill on the page.
//
// THERE IS NO "UNDO THE LAST IMPORT" BUTTON HERE, and the mockup's is the kind
// of control that is easy to draw and expensive to mean. The app has no undo
// stack; an import calls `replaceAll` and the previous dataset is gone. A
// permanently disabled button promising an undo that does not exist is worse
// than the honest sentence, which is that an export is the only copy you
// control — the same sentence the band at the top of the page makes.

import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import { exportJson, importJsonFile } from '@/state/persistence';
import { Button, ConfirmDialog, useToast } from '@/components/ui';
import { Panel, ReadValue, ControlNote } from './Panel';
import type { DataModel } from './dataModel';

/** The size of the file the Export button is about to write — the same text
 *  `exportJson` serialises, measured in bytes rather than in UTF-16 units so a
 *  roster of non-ASCII names is not reported 30% small. */
function exportSize(text: string): string {
  const bytes = new TextEncoder().encode(text).length;
  return bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`;
}

export function DatasetPanel({ model }: { model: DataModel }) {
  const data = useData();
  const replaceAll = useStore((s) => s.replaceAll);
  const resetToSeed = useStore((s) => s.resetToSeed);
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Serialising the whole snapshot is not free, so it happens once per
  // snapshot identity rather than once per render. The store replaces `data`
  // wholesale on every mutation, which is exactly the dependency this wants.
  const size = useMemo(() => exportSize(JSON.stringify(data, null, 2)), [data]);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const result = await importJsonFile(file);
    if (result.ok && result.data) {
      replaceAll(result.data);
      toast.show(`Imported ${file.name}. Everything on every screen is now that file.`, 'success');
    } else {
      toast.show((result.errors ?? ['Import failed.']).join('; '), 'error');
    }
  };

  return (
    <Panel
      id="dataset"
      description={
        <>
          Everything on every screen — the roster, the allocations, the estimates, the contracts and
          the four panels above — is one dataset. These four controls are the only way it moves in
          or out whole.
        </>
      }
      footnote={
        <>
          Reset loads the demo dataset: {model.peopleTotal} people, {model.projectCount} projects
          and the rate card above, all of it fictional. It is the one control here that cannot be
          walked back, which is why it is drawn in the deficit ink and never filled — this system
          allows one filled pill per band, and it is not this.
        </>
      }
    >
      <div className="dgrid dgrid--2">
        <ReadValue
          label="Where this is kept"
          help="Every window sees the same numbers, two people editing at once cannot overwrite each other, and clearing browser data loses nothing."
          block
        >
          The shared project store
        </ReadValue>
        <ReadValue
          label="Autosave"
          help="There is no Save button anywhere in the cockpit. This is not a setting; it is how the product works."
          block
        >
          On, for everyone
        </ReadValue>
      </div>

      <div className="dgrid dgrid--2">
        <div className="dfield">
          <span className="ui-field-label">Export</span>
          <div className="dactions">
            <Button variant="secondary" size="sm" onClick={() => exportJson(data)}>
              Export the dataset
            </Button>
            <span className="dactions__m num">{size}</span>
          </div>
          <ControlNote>
            One JSON file, stamped with today&apos;s date. It is the only copy you control.
          </ControlNote>
        </div>

        <div className="dfield">
          <span className="ui-field-label">Import</span>
          <div className="dactions">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
            >
              Choose a file
            </Button>
            {/* `display: none`, not a clipped 1px box: the labelled control
                is the button above, and a hidden-but-present file input is a
                second, unnamed one in the tab order. Display:none takes it out
                of the accessibility tree entirely, which is correct here and
                is why it does not need (and must not have) aria-hidden. */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              className="dfile"
              onChange={(e) => {
                void handleFileChange(e);
              }}
            />
          </div>
          <ControlNote>
            The file replaces everything, immediately and for everyone. It is checked and migrated
            first; anything that fails is refused whole.
          </ControlNote>
        </div>
      </div>

      <div className="dgrid dgrid--2">
        <div className="dfield">
          <span className="ui-field-label">Start again</span>
          <div className="dactions">
            <Button variant="destructive" size="sm" onClick={() => setConfirmReset(true)}>
              Reset to the demo dataset
            </Button>
          </div>
          <ControlNote>
            Throws away every change above. Export first if you want any of it back.
          </ControlNote>
        </div>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Reset to the demo dataset"
        message={`This replaces the ${model.projectCount} projects, ${model.peopleTotal} people and the rate card above with the demo seed, for everyone, and it cannot be undone. There is no copy unless you exported one.`}
        confirmLabel="Reset"
        danger
        onConfirm={() => {
          resetToSeed();
          setConfirmReset(false);
          toast.show('Reset to the demo dataset.', 'success');
        }}
        onCancel={() => setConfirmReset(false)}
      />
    </Panel>
  );
}

export default DatasetPanel;
