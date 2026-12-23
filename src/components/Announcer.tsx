import { useEffect, useRef, useState } from 'react';
import { onAnnounce } from '../lib/announce';

/**
 * The app's polite live region. Renders one visually hidden line of text.
 *
 * Mount ONCE, high enough that it outlives every route — it is in AppShell,
 * above <main>. That placement is not cosmetic: a live region has to be in the
 * DOM and idle BEFORE the text arrives, because assistive tech watches existing
 * regions for mutations. A region mounted in the same commit as its message is
 * the classic version of this bug that tests green and announces nothing, so
 * this component renders the wrapper unconditionally and only ever changes what
 * is inside it.
 *
 * `role="status"` and `aria-live="polite"` together, matching Toast.tsx — the
 * role implies the live value, and the pair is stated anyway because the older
 * screen-reader/browser combinations that ignore one honour the other.
 *
 * `aria-atomic="true"` IS A RESTATEMENT, NOT A DIFFERENTIATOR, and the first
 * version of this comment had it backwards: it claimed the attribute set this
 * region apart from the toast stack, which "would re-read every toast still on
 * screen" without it. Both are `role="status"`, and `status` carries an implicit
 * `aria-atomic: true` (WAI-ARIA, alongside its implicit `aria-live: polite`) —
 * so the toast region is already atomic and making it otherwise would take an
 * explicit `aria-atomic="false"`. The attribute is spelled out here for the same
 * reason `aria-live` is: the older screen-reader/browser combinations that read
 * the role's implicit values inconsistently. What it buys is what a single
 * replaced sentence needs anyway — "of 8 projects" read on its own says nothing.
 *
 * A REPEATED message is announced too: a region whose text does not change
 * says nothing, so an identical message clears the region and sets the text
 * again on the next frame. The text is cleared after CLEAR_MS so a stale line
 * is not left for a screen-reader user to browse into. Distinct messages are
 * shown at once and the last one wins, which already coalesces a burst.
 *
 * It renders text and never a control: nothing here is focusable, so nothing
 * here can be landed on and then vanish under the user.
 */
/** How long a message stays in the region before it is emptied. */
const CLEAR_MS = 5000;

export function Announcer() {
  const [message, setMessage] = useState('');
  const shown = useRef('');

  useEffect(() => {
    let frame = 0;
    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    const show = (next: string) => {
      shown.current = next;
      setMessage(next);
    };
    const off = onAnnounce((next) => {
      cancelAnimationFrame(frame);
      clearTimeout(clearTimer);
      if (next !== '' && next === shown.current) {
        show('');
        frame = requestAnimationFrame(() => show(next));
      } else {
        show(next);
      }
      clearTimer = setTimeout(() => show(''), CLEAR_MS);
    });
    return () => {
      off();
      cancelAnimationFrame(frame);
      clearTimeout(clearTimer);
    };
  }, []);

  return (
    <div className="sr-live" role="status" aria-live="polite" aria-atomic="true">
      {message}
    </div>
  );
}

export default Announcer;
