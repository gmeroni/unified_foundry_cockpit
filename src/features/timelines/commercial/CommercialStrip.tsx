'use client';

// The commercial strip under the board header (design §3.6): one headline, five
// labelled figures, quotation chips and the Burn-up button.
//
// IT RENDERS NOTHING when the person is not a cockpit reader (no request is
// made), when the server answers 403 or 404, and while the first answer is in
// flight (a slot that fills in later is better than a flash of strip for people
// who will be refused). Any other failure is one quiet line with Retry; the plan
// is unaffected.
//
// THE FIGURES CARRY THEIR SOURCE in a `title` and in screen-reader text:
// "Quoted: from 2 linked quotations". A dash is read as the reason ("not priced
// yet", "no rate yet"). Below 1280px the five figures leave the strip (CSS); the
// panel still holds every one of them.
//
// `canLink` with no links shows "Link a quotation", which calls `onLink`: the
// board frame owns the picker dialog.

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import { useBoard, useUserPrefs } from '@/features/timelines/state';
import { CommercialPanel } from './CommercialPanel';
import { DASH, chips, figures, headline } from './commercialModel';
import { useCommercial } from './useCommercial';

export interface CommercialStripProps {
  boardId: string;
  canLink: boolean;
  /** Opens the frame's quotation picker. */
  onLink?: () => void;
}

const VISIBLE_CHIPS = 2;

export function CommercialStrip({ boardId, canLink, onLink }: CommercialStripProps) {
  const cockpit = useBoard((s) => s.access.cockpit);
  const sub = useBoard((s) => s.access.sub);
  const today = useBoard((s) => s.today);
  const { prefs } = useUserPrefs(sub);
  const res = useCommercial(boardId, cockpit);
  const [open, setOpen] = useState(false);

  // REFETCH WHEN THE LINKS CHANGE, AND ONLY ONCE THE CHANGE IS SAVED. The figures are
  // computed server-side from the saved links, and the resource above fetches once per
  // board, so linking or unlinking a quotation left the strip showing the old answer until
  // a reload (found by e2e/timelines-commercial.spec.ts). The link is applied here at once
  // and saved a moment later; asking before the save lands would fetch the old links again,
  // hence the `pending === 0` gate.
  const linkKey = useBoard((s) => s.links.map((l) => l.projectId).join(','));
  const saved = useBoard((s) => s.save.pending === 0);
  // Null when this strip mounted mid-save (a first link mounts it): its first fetch may
  // have missed the link, so the first settled state refetches too.
  const fetchedFor = useRef<string | null>(saved ? linkKey : null);
  const { reload } = res;
  useEffect(() => {
    if (!saved || fetchedFor.current === linkKey) return;
    fetchedFor.current = linkKey;
    reload();
  }, [saved, linkKey, reload]);

  if (!cockpit || res.status === 'idle' || res.status === 'loading') return null;
  if (res.status === 'error') {
    const code = res.failure?.code;
    if (code === 'forbidden' || code === 'not-found' || code === 'unauthenticated') return null;
    return (
      <div className="tl-strip tl-strip--error" role="status">
        <span>Burn figures did not load. The plan is unaffected.</span>
        <Button variant="ghost" size="sm" onClick={res.reload}>
          Retry
        </Button>
      </div>
    );
  }
  const data = res.data;
  if (data === null) return null;

  const h = headline(data, prefs.dateFormat);
  const figs = figures(data);
  const cs = chips(data);
  const shown = cs.slice(0, VISIBLE_CHIPS);
  const hidden = cs.length - shown.length;
  const noLinks = data.quotations.length === 0;

  return (
    <section className="tl-strip" aria-label="Commercial">
      <p className="tl-strip__headline">
        {h.slip === null ? (
          h.text
        ) : (
          <>
            {h.text.slice(0, h.text.indexOf(h.slip))}
            <span className={h.tone === 'late' ? 'tl-late' : 'tl-early'}>{h.slip}</span>
            {h.text.slice(h.text.indexOf(h.slip) + h.slip.length)}
          </>
        )}
      </p>

      <dl className="tl-strip__figs">
        {figs.map((f) => (
          <div key={f.key} className="tl-strip__fig" title={`${f.label}: ${f.source}`}>
            <dt>{f.label}</dt>
            <dd>
              {f.value === DASH ? (
                <>
                  <span aria-hidden="true">{DASH}</span>
                  <span className="tl-sr">{f.reason}</span>
                </>
              ) : (
                f.value
              )}
              <span className="tl-sr">{`, ${f.source}`}</span>
            </dd>
          </div>
        ))}
      </dl>

      {noLinks ? (
        canLink && onLink ? (
          <Button variant="secondary" size="sm" onClick={onLink}>
            Link a quotation
          </Button>
        ) : null
      ) : (
        <ul className="tl-strip__chips" aria-label="Linked quotations">
          {shown.map((c) => (
            <li key={c.key} className={`tl-chip tl-chip--${c.kind}`}>
              {c.text}
            </li>
          ))}
          {hidden > 0 ? <li className="tl-chip tl-chip--more">+{hidden}</li> : null}
        </ul>
      )}

      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Burn-up
      </Button>

      <CommercialPanel
        open={open}
        onClose={() => setOpen(false)}
        data={data}
        today={today}
        format={prefs.dateFormat}
        canLink={canLink}
        onLink={onLink}
      />
    </section>
  );
}
