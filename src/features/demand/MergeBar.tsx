// The floating bar that appears once you have picked a project to merge.
//
// A SEPARATE FILE BECAUSE IT IS THE ONE THING ON THIS PAGE THAT IS NOT IN THE
// PAGE. It is `position: fixed`, so it is the only block whose placement is not
// decided by the layout above it, and burying thirty lines of it at the bottom
// of the view file is how it kept getting read as part of the list.
//
// IT TELLS YOU WHAT IS MISSING, not just what is selected. One project picked
// is not an error and must not read as one; the hint says what the next click
// has to be.

import { Button } from '@/components/ui';
import { plural } from '@/lib/words';

export interface MergeBarProps {
  count: number;
  canCombine: boolean;
  onClear: () => void;
  onCombine: () => void;
}

export function MergeBar({ count, canCombine, onClear, onCombine }: MergeBarProps) {
  return (
    <div className="dm-merge" role="region" aria-label="Combined team selection">
      <span className="dm-merge__count num">
        {count} {plural(count, 'project')} selected
      </span>
      <span className="dm-merge__hint">
        {canCombine ? 'Preview the merged team' : 'Pick at least one more project'}
      </span>
      <div className="dm-merge__actions">
        <Button variant="secondary" size="sm" onClick={onClear}>
          Clear
        </Button>
        <Button size="sm" disabled={!canCombine} onClick={onCombine}>
          Combine team
        </Button>
      </div>
    </div>
  );
}

export default MergeBar;
