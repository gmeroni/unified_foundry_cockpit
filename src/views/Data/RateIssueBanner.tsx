// The one banner on this screen, and it is a CAUTION rather than a CRITICAL.
//
// THE MOCKUP SAYS "THIS RATE CARD WILL NOT SAVE". It will. There is no rate
// ordering rule anywhere in state/validation.ts, nothing in the store refuses
// a write, and autosave commits whatever is typed the moment the field is
// left — so a banner claiming the card is held unwritten would be the single
// most damaging sentence this screen could carry: a reader who believes it
// leaves the premium rate below the simple one, thinks nothing has been
// written, and has in fact just re-priced every flex quarter for everyone.
//
// What IS true is that the card will price work the wrong way round, and that
// nothing else in the app will ever tell them. Stripe Apps' Banner publishes
// exactly `default | caution | critical`; `caution` is the register for a
// condition that is real, unresolved and not an error — and its role is
// `status` rather than `alert`, so it waits its turn instead of interrupting
// a reader who is mid-field.
//
// ONE BANNER FOR ALL OF THEM. Two cautions stacked is two things to dismiss
// and one thing to read; the detail lines are listed inside the single one.

import { Banner } from '@/components/ui';
import type { RateIssueModel } from './dataModel';

export function RateIssueBanner({ issues }: { issues: ReadonlyArray<RateIssueModel> }) {
  if (issues.length === 0) return null;
  const one = issues.length === 1;

  return (
    <Banner
      type="caution"
      title={
        one
          ? issues[0].title
          : `${issues.length} rates on this card price work the wrong way round`
      }
      detail={
        one ? (
          issues[0].detail
        ) : (
          <>
            {issues.map((i) => (
              <span className="dissue" key={`${i.kind}-${String(i.field)}`}>
                {i.detail}
              </span>
            ))}
          </>
        )
      }
      action={
        <a className="dlink" href="#rates">
          Go to the rate card →
        </a>
      }
    />
  );
}

export default RateIssueBanner;
