'use client';

// The Mapping view's rail: three short cards, and nothing the map already says.
//   Ambiguous stories        two project names on one story: it counts for
//                            neither. Fixed in DevOps, so no control.
//   Names with no DevOps work  the quoted man-days that have no stories yet.
//   Your tag rules           each with Remove; a stale one carries "Check" and
//                            says it decides nothing.
// NO CLAIM CARD AND NO LIST OF UNMATCHED TAG SETS: the claim is the section's
// head, and the "Not connected" band is the list. A card for either would say a
// number twice, and the second copy is the one that drifts.
//
// A card with nothing in it does not render. A viewer sees the lists and no
// Remove.

import { formatMD } from '@/lib/format';
import { formatSp, type MappingModel } from './mappingModel';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function MappingRail({
  mapping,
  canEdit,
  onRemove,
}: {
  mapping: MappingModel;
  canEdit: boolean;
  onRemove: (tag: string) => void;
}) {
  const { ambiguous, idle, rules } = mapping.rail;
  return (
    <div className="mp-rs">
      {ambiguous.length > 0 ? (
        <section className="card mp-card" aria-labelledby="mp-amb-h">
          <h3 className="mp-card__h" id="mp-amb-h">
            Ambiguous stories
          </h3>
          <p className="mp-card__p">
            Two project names on one story: it counts for neither. Drop one tag in DevOps.
          </p>
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul className="mp-rl" role="list">
            {ambiguous.map((a) => (
              <li key={a.names.join('\u0000')}>
                <span className="mp-rl__m">
                  {a.names.map((n, i) => (
                    <span key={n}>
                      {i > 0 ? ' and ' : ''}
                      <b>{n}</b>
                    </span>
                  ))}
                </span>
                <span className="mp-rl__n num">{plural(a.stories, 'story', 'stories')}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {idle.length > 0 ? (
        <section className="card mp-card" aria-labelledby="mp-idle-h">
          <h3 className="mp-card__h" id="mp-idle-h">
            Names with no DevOps work
          </h3>
          <p className="mp-card__p">No story counts under these yet.</p>
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul className="mp-rl" role="list">
            {idle.map((n) => (
              <li key={n.name}>
                <span className="mp-rl__m">
                  <b>{n.name}</b>
                </span>
                <span className="mp-rl__n num">{formatMD(n.md)} quoted</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {rules.length > 0 ? (
        <section className="card mp-card" aria-labelledby="mp-rules-h">
          <h3 className="mp-card__h" id="mp-rules-h">
            Your tag rules
          </h3>
          <p className="mp-card__p">A rule never beats a name tag. It applies to every extract.</p>
          {/* eslint-disable-next-line jsx-a11y/no-redundant-roles */}
          <ul className="mp-rl" role="list">
            {rules.map((r) => (
              <li key={r.tag}>
                <span className="mp-rl__m">
                  {r.stale ? (
                    <>
                      <span className="mp-chk">Check</span>{' '}
                    </>
                  ) : null}
                  <b>{r.tag}</b> counts as <b>{r.target}</b>
                  {r.stale ? '. No project has this name; the rule decides nothing.' : ''}
                </span>
                {r.stories !== null && !r.stale ? (
                  <span className="mp-rl__n num">
                    {plural(r.stories, 'story', 'stories')} · {formatSp(r.sp)} SP
                  </span>
                ) : null}
                {canEdit ? (
                  <button
                    type="button"
                    className="mp-mb"
                    aria-label={`Remove the rule for ${r.tag}`}
                    onClick={() => onRemove(r.tag)}
                  >
                    Remove
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
