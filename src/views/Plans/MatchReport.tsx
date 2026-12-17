'use client';

// The DevOps matching report, in the Links view's rail: a navy claim, and the
// tables in a plain card beneath it (DESIGN.md "The skill table in a rail").
// NO TABLE INSIDE THE NAVY PANEL: a card in the panel would need an ink for
// every cell on a ground the table was never specified against.
//
// WHAT IT SHOWS, in the order a reader acts on it: stories whose tags match no
// project, one row per SET of tags with a total, and beside them the stories
// with no tag at all (fix the tags); ambiguous stories (drop one tag), prefix matches (the rule the user
// confirmed on 2026-12-17: "GATEWAY DATA VIZ" counts for Gateway, and every
// one is listed so a new one is seen and not silently counted), names with no
// DevOps work, and the import dates. Empty sections do not
// render. Long lists stop at LIMIT and say how many are not shown: the rail is
// sticky and has to fit a screen.
//
// NO DEVOPS IMPORT, no tables: there is nothing to match yet.

/* eslint-disable jsx-a11y/no-redundant-roles --
   list-style: none drops list semantics in Safari; role="list" restores them. */

import type { UnmatchedTagSet } from '@/domain/plan';
import { formatMD } from '@/lib/format';
import { importLines } from './heroModel';
import { ambiguousRows, prefixRows, reportClaim } from './linksModel';
import type { PlansModel } from './plansModel';

export interface MatchReportProps {
  model: PlansModel;
}

const LIMIT = 8;

/** A column of the tag-set table, totalled: the rows partition the stories. */
function sum(rows: readonly UnmatchedTagSet[], key: 'stories' | 'sizedStories' | 'md'): number {
  return Math.round(rows.reduce((n, r) => n + r[key], 0) * 1e4) / 1e4;
}

function More({ shown, total }: { shown: number; total: number }) {
  return total > shown ? <p className="pl-rep__more">and {total - shown} more not shown</p> : null;
}

export function MatchReport({ model }: MatchReportProps) {
  const { claim, note } = reportClaim(model);
  const report = model.report;
  const prefixes = prefixRows(model);
  const ambiguous = ambiguousRows(model);
  const unmatched = report?.unmatchedTagSets ?? [];
  const untagged = report?.untagged ?? 0;
  const unused = report?.unusedNames ?? [];

  return (
    <div className="layout__rail pl-rail">
      <section className="rail" aria-labelledby="pl-rail-h">
        <h2 className="rail__h" id="pl-rail-h">
          {claim}
        </h2>
        <p className="rail__p">{note}</p>
      </section>

      {report ? (
        <div className="card pl-rep">
          {unmatched.length > 0 || untagged > 0 ? (
            <section aria-labelledby="pl-rep-unmatched">
              <h3 className="pl-rep__h" id="pl-rep-unmatched">
                Tags that match no project
              </h3>
              {unmatched.length > 0 ? (
                <table className="pl-tbl num" aria-labelledby="pl-rep-unmatched">
                  <thead>
                    <tr>
                      <th scope="col">Tags on the story</th>
                      <th scope="col">Stories</th>
                      <th scope="col">Sized</th>
                      <th scope="col">MD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unmatched.slice(0, LIMIT).map((t) => (
                      <tr key={t.tags.join('\u0000')}>
                        <th scope="row">{t.tags.join(' · ')}</th>
                        <td>{t.stories}</td>
                        <td>{t.sizedStories}</td>
                        <td>{formatMD(t.md)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {unmatched.length > 1 ? (
                    <tfoot>
                      <tr>
                        <th scope="row">Total</th>
                        <td>{sum(unmatched, 'stories')}</td>
                        <td>{sum(unmatched, 'sizedStories')}</td>
                        <td>{formatMD(sum(unmatched, 'md'))}</td>
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              ) : null}
              <More shown={LIMIT} total={unmatched.length} />
              {untagged > 0 ? (
                <p className="pl-rep__line">
                  <span>
                    {untagged === 1 ? 'Story with no tag at all' : 'Stories with no tag at all'}
                  </span>
                  <span className="num">{untagged}</span>
                </p>
              ) : null}
            </section>
          ) : null}

          {ambiguous.length > 0 ? (
            <section aria-labelledby="pl-rep-ambiguous">
              <h3 className="pl-rep__h" id="pl-rep-ambiguous">
                Ambiguous stories
              </h3>
              <table className="pl-tbl" aria-labelledby="pl-rep-ambiguous">
                <thead>
                  <tr>
                    <th scope="col">Story</th>
                    <th scope="col">Could be</th>
                  </tr>
                </thead>
                <tbody>
                  {ambiguous.slice(0, LIMIT).map((a) => (
                    <tr key={a.id}>
                      <th scope="row">{a.title}</th>
                      <td>{a.candidates.join(' or ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <More shown={LIMIT} total={ambiguous.length} />
            </section>
          ) : null}

          {prefixes.length > 0 ? (
            <section aria-labelledby="pl-rep-prefix">
              <h3 className="pl-rep__h" id="pl-rep-prefix">
                Matched by prefix
              </h3>
              <table className="pl-tbl num" aria-labelledby="pl-rep-prefix">
                <thead>
                  <tr>
                    <th scope="col">Tag to project</th>
                    <th scope="col">Stories</th>
                  </tr>
                </thead>
                <tbody>
                  {prefixes.slice(0, LIMIT).map((r) => (
                    <tr key={`${r.tag}:${r.name}`}>
                      <th scope="row">
                        {r.tag} to {r.name}
                      </th>
                      <td>{r.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <More shown={LIMIT} total={prefixes.length} />
            </section>
          ) : null}

          {unused.length > 0 ? (
            <section aria-labelledby="pl-rep-unused">
              <h3 className="pl-rep__h" id="pl-rep-unused">
                Names with no DevOps work
              </h3>
              <ul className="pl-rep__list" role="list">
                {unused.slice(0, LIMIT).map((n) => (
                  <li key={n.key}>{n.name}</li>
                ))}
              </ul>
              <More shown={LIMIT} total={unused.length} />
            </section>
          ) : null}

          <section aria-labelledby="pl-rep-dates">
            <h3 className="pl-rep__h" id="pl-rep-dates">
              Imported
            </h3>
            <ul className="pl-rep__dates num" role="list">
              {importLines(model).map((l) => (
                <li key={l.key}>
                  <span>{l.key === 'plan' ? 'Plan export' : 'DevOps extract'}</span>
                  <span>{l.date ?? 'not imported'}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}
    </div>
  );
}
