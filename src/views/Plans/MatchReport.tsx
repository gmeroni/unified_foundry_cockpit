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
// NO DEVOPS IMPORT, no tables: there is nothing to match yet. The tag rules
// still list, since they are state and outlive any one extract.
//
// TAG RULES (src/domain/plan.ts `TagRule`). An editor's "Assign" on a row of
// the tag table opens TagRuleForm under that row; saving adds the rule, the row
// leaves the table because its stories now match, and focus moves to the rules
// list, where the new rule is. The list shows every rule with what it decided
// in this extract, and a stale one (its project name is gone) says so in words
// beside the "Check" chip. A viewer sees the list and no controls.

/* eslint-disable jsx-a11y/no-redundant-roles --
   list-style: none drops list semantics in Safari; role="list" restores them. */

import { Fragment, useRef, useState, type RefObject } from 'react';
import type { UnmatchedTagSet } from '@/domain/plan';
import { formatMD } from '@/lib/format';
import { importLines } from './heroModel';
import { ambiguousRows, prefixRows, reportClaim, ruleRows, type RuleRow } from './linksModel';
import type { PlansModel } from './plansModel';
import { TagRuleForm } from './TagRuleForm';

export interface MatchReportProps {
  model: PlansModel;
  canEdit?: boolean;
  onSetRule?: (tag: string, projectName: string | null) => void;
  onRemoveRule?: (tag: string) => void;
}

const setKey = (t: UnmatchedTagSet): string => t.tags.join('\u0000');

const LIMIT = 8;

/** A column of the tag-set table, totalled: the rows partition the stories. */
function sum(rows: readonly UnmatchedTagSet[], key: 'stories' | 'sizedStories' | 'md'): number {
  return Math.round(rows.reduce((n, r) => n + r[key], 0) * 1e4) / 1e4;
}

function More({ shown, total }: { shown: number; total: number }) {
  return total > shown ? <p className="pl-rep__more">and {total - shown} more not shown</p> : null;
}

function RuleList({
  rules,
  headRef,
  onRemove,
}: {
  rules: RuleRow[];
  headRef: RefObject<HTMLHeadingElement | null>;
  onRemove?: (tag: string) => void;
}) {
  return (
    <section aria-labelledby="pl-rep-rules">
      <h3 className="pl-rep__h" id="pl-rep-rules" tabIndex={-1} ref={headRef}>
        Tag rules
      </h3>
      <ul className="pl-rules" role="list">
        {rules.map((r) => (
          <li key={r.tag} className="pl-rule">
            <p className="pl-rule__main">
              <span className="pl-rule__tag">{r.tag}</span>
              <span className="pl-rule__to">
                {r.stale ? (
                  <>
                    <span className="pl-review__warn" aria-hidden="true">
                      Check
                    </span>
                    <span className="pl-review__sr">Needs a look: </span>
                  </>
                ) : null}
                counts as <strong>{r.target}</strong>
                {r.stale ? '. No project has this name now; the rule decides nothing.' : ''}
              </span>
            </p>
            {r.stories !== null && !r.stale ? (
              <span className="pl-rule__n num">
                {r.stories === 1 ? '1 story' : `${r.stories} stories`}
                {r.md > 0 ? ` · ${formatMD(r.md)}` : ''}
              </span>
            ) : null}
            {onRemove ? (
              <button
                type="button"
                className="pl-linkbtn pl-rule__rm"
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
  );
}

export function MatchReport({ model, canEdit = false, onSetRule, onRemoveRule }: MatchReportProps) {
  const { claim, note } = reportClaim(model);
  const [assigning, setAssigning] = useState<string | null>(null);
  const rulesHead = useRef<HTMLHeadingElement>(null);
  const rules = ruleRows(model);
  const editable = canEdit && onSetRule !== undefined;
  const assignId = (k: string) =>
    `pl-assign-${[...k].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)}`;

  // After a save the rules list holds the new rule: focus goes there. After a
  // cancel it goes back to the row's Assign button. Both a frame later, once
  // the form has left the DOM.
  const save = (tag: string, projectName: string | null) => {
    onSetRule?.(tag, projectName);
    setAssigning(null);
    requestAnimationFrame(() => rulesHead.current?.focus());
  };
  // A removed rule's row is gone: focus stays in the list, or goes to the tag
  // table its stories return to when it was the last.
  const remove = onRemoveRule
    ? (tag: string) => {
        onRemoveRule(tag);
        requestAnimationFrame(() =>
          (rulesHead.current ?? document.getElementById('pl-rep-unmatched'))?.focus(),
        );
      }
    : undefined;
  const cancel = (k: string) => {
    setAssigning(null);
    requestAnimationFrame(() => document.getElementById(assignId(k))?.focus());
  };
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
              <h3 className="pl-rep__h" id="pl-rep-unmatched" tabIndex={-1}>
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
                    {unmatched.slice(0, LIMIT).map((t) => {
                      const k = setKey(t);
                      const open = assigning === k;
                      return (
                        <Fragment key={k}>
                          <tr className={open ? 'is-assigning' : undefined}>
                            <th scope="row">
                              {t.tags.join(' · ')}
                              {editable && !open ? (
                                <button
                                  type="button"
                                  id={assignId(k)}
                                  className="pl-linkbtn pl-rep__assign"
                                  aria-label={`Assign the stories tagged ${t.tags.join(', ')}`}
                                  onClick={() => setAssigning(k)}
                                >
                                  Assign
                                </button>
                              ) : null}
                            </th>
                            <td>{t.stories}</td>
                            <td>{t.sizedStories}</td>
                            <td>{formatMD(t.md)}</td>
                          </tr>
                          {open ? (
                            <tr className="pl-assign-row">
                              <td colSpan={4}>
                                <TagRuleForm
                                  model={model}
                                  set={t}
                                  onSave={save}
                                  onCancel={() => cancel(k)}
                                />
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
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

          {rules.length > 0 ? (
            <RuleList rules={rules} headRef={rulesHead} onRemove={canEdit ? remove : undefined} />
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
      ) : rules.length > 0 ? (
        <div className="card pl-rep">
          <RuleList rules={rules} headRef={rulesHead} onRemove={canEdit ? remove : undefined} />
        </div>
      ) : null}
    </div>
  );
}
