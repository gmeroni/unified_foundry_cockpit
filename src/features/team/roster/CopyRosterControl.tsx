// CopyRosterControl — pick a quarter that already has a roster, and carry it onto
// the one being viewed. The team rarely turns over wholesale between quarters, so
// staffing Q4 by re-typing twelve names is work the app can do for you; this is
// that button.
//
// It brings the weekly FTE cells across with the people (copyRosterFromQuarter
// does both, mapping months positionally), because a roster with no hours in it
// is not a plan. But that is a STARTING POINT and nothing more — the two live
// quarters are staffed at genuinely different levels — so the toast names the
// counts that landed and says to edit them, and the numbers it prints are
// checkable against the grid underneath.
//
// Mounted in exactly ONE place at a time: beside the Add form while the quarter
// is staffed, and as the empty state's primary action while it is not. Both
// instances carry the same accessible names, and two live copies of them would
// make `getByLabel('Copy roster from quarter')` ambiguous under Playwright's
// strict mode.

import { useState } from 'react';
import { Button, Select, useToast } from '@/components/ui';
import { useStore } from '@/state/store';

export interface CopyRosterControlProps {
  /** The quarter being viewed — the copy lands here. */
  target: string;
  /**
   * Quarters that hold a roster, chronological, `target` excluded. The caller
   * derives it; an empty list means there is nothing to copy from, and the
   * caller renders nothing rather than a disabled control.
   */
  sources: string[];
  /**
   * Which source to start on. Passed in rather than picked here because
   * "the quarter just before this one" needs the chronological universe the
   * quarter switcher owns, and this component only sees a filtered slice of it.
   */
  defaultSource: string;
  /** 'toolbar' sits beside the Add form; 'empty' is the empty state's CTA. */
  placement?: 'toolbar' | 'empty';
}

export function CopyRosterControl({
  target,
  sources,
  defaultSource,
  placement = 'toolbar',
}: CopyRosterControlProps) {
  const copyRosterFromQuarter = useStore((s) => s.copyRosterFromQuarter);
  const toast = useToast();

  const [source, setSource] = useState(defaultSource);

  // Keep the choice valid when the offered list changes underneath us — the
  // quarter switcher moved, or someone emptied the source quarter from another
  // tab. Adjusted during render rather than in an effect, the same way the Add
  // form's skill choice is: an effect would let one frame paint a control that
  // would copy from a quarter it is no longer offering.
  if (sources.length > 0 && !sources.includes(source)) {
    setSource(sources.includes(defaultSource) ? defaultSource : sources[sources.length - 1]);
  }

  const handleCopy = () => {
    if (!source) return;
    const { resources, cells } = copyRosterFromQuarter(source, target);
    // Zero is not a failure and not an error: it means the target already holds
    // everyone the source does. Saying so is more use than a silent no-op.
    if (resources === 0) {
      toast.show(`Everyone staffed in ${source} is already on ${target}.`, 'info');
      return;
    }
    const people = `${resources} ${resources === 1 ? 'person' : 'people'}`;
    const weeks = `${cells} weekly ${cells === 1 ? 'cell' : 'cells'}`;
    toast.show(
      `Copied ${people} and ${weeks} from ${source}. Edit the FTE to match ${target}.`,
      'success',
    );
  };

  return (
    <div className={`capacity__copy capacity__copy--${placement}`}>
      <span className="capacity__copy-label">Copy roster from</span>
      <Select
        value={source}
        onChange={setSource}
        options={sources.map((q) => ({ value: q, label: q }))}
        ariaLabel="Copy roster from quarter"
      />
      <Button
        variant={placement === 'empty' ? 'primary' : 'secondary'}
        onClick={handleCopy}
        disabled={!source}
      >
        Copy into {target}
      </Button>
    </div>
  );
}

export default CopyRosterControl;
