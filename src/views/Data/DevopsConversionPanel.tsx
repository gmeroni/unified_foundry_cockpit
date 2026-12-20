'use client';

// A CLIENT BOUNDARY OF ITS OWN: app/(cockpit)/plans/settings/page.tsx is a server
// component and imports this panel directly, so without the directive its hooks
// (useState, useCommittedDraft, the store) would be compiled as server code.
//
// DevOps conversion — how many man-days one story point is worth.
//
// RENDERED ON DELIVERY MONITOR'S SETTINGS PAGE (/plans/settings), not on this
// screen. It was panel 03 of Data & Settings, which is Financials' page now, and
// the factor is a delivery setting. The file stays beside Panel and data.css,
// whose furniture and classes it is drawn with; the route composes it into
// views/PlansSettings, because a view may not reach into another view. Its id is
// not in PANELS, so it passes its own title and carries no number.
//
// ONE GLOBAL FACTOR. DevOps Effort is in story points; the quotations are in
// man-days. Delivery Monitor multiplies one by this so the two compare. Factor 1
// ("a story point is a man-day") is what every database starts with and changes no
// number until somebody sets a real one (db/migrations/0009_delivery_settings.sql).
//
// STRICTLY POSITIVE. Zero would silently zero every burn figure, so an empty,
// non-numeric, zero or negative draft is refused with a reason and the committed
// value stays -- the same rule the rate card applies to an emptied box, one notch
// stricter (the rate card allows zero). The refusal is announced once, by
// useCommittedDraft through the app's persistent live region.
//
// A VIEWER SEES THE VALUE AS TEXT (`ReadValue`), not a disabled box. `canEdit` is a
// hint from the server page; the authority is PUT /api/state, which refuses a
// viewer. The section id `devops-conversion` is a link target: Delivery Monitor's
// burn head points at /plans/settings#devops-conversion (burnModel.ts).

import { useState } from 'react';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import { Panel, ReadValue } from './Panel';

/** Why a draft cannot be the factor, or null. */
function factorProblem(draft: string): string | null {
  const trimmed = draft.trim();
  if (trimmed === '') return 'Enter the man-days one story point is worth. Nothing was saved.';
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 'The factor must be more than zero. Nothing was saved.';
  }
  return null;
}

export function DevopsConversionPanel({ canEdit = true }: { canEdit?: boolean }) {
  const mdPerSp = useData().deliveryConfig.mdPerSp;
  const setMdPerSp = useStore((s) => s.setMdPerSp);
  const [reason, setReason] = useState<string | null>(null);

  const { inputProps } = useCommittedDraft<number>({
    value: mdPerSp,
    toDraft: String,
    parse: (d) => {
      const problem = factorProblem(d);
      setReason(problem);
      return problem === null ? Number(d.trim()) : null;
    },
    invalidMessage: (d) => factorProblem(d) ?? 'Not saved.',
    onCommit: setMdPerSp,
  });

  return (
    <Panel
      id="devops-conversion"
      title="DevOps conversion"
      description={
        <>
          DevOps Effort is in story points. Delivery Monitor converts it with this factor so it
          compares with the quotations in man-days.
        </>
      }
    >
      {canEdit ? (
        <div className="dfield">
          <label className="ui-field-label" htmlFor="md-per-sp">
            1 story point =
          </label>
          <span className="dconv">
            <input
              id="md-per-sp"
              className={`ui-field num dconv__f${reason ? ' ui-field--error' : ''}`}
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              required
              aria-invalid={reason ? true : undefined}
              aria-describedby="md-per-sp-h"
              {...inputProps}
              onChange={(e) => {
                setReason(null);
                inputProps.onChange(e);
              }}
              onKeyDown={(e) => {
                // Escape restores the committed value, so its refusal goes too.
                if (e.key === 'Escape') setReason(null);
                inputProps.onKeyDown(e);
              }}
            />
            <span className="dconv__u">man-days</span>
          </span>
          <span
            id="md-per-sp-h"
            className={`ui-field-help${reason ? ' ui-field-help--error' : ''}`}
          >
            {reason ?? 'Applies to every project. 1 means a story point counts as a man-day.'}
          </span>
        </div>
      ) : (
        <ReadValue
          label="1 story point ="
          numeric
          help="Applies to every project. 1 means a story point counts as a man-day."
        >
          {mdPerSp} man-days
        </ReadValue>
      )}
    </Panel>
  );
}

export default DevopsConversionPanel;
