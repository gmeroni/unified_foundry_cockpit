'use client';

// Make a tag rule from one row of "Tags that match no project": which of the
// row's tags decides, and what stories carrying it count as. It opens IN PLACE,
// as a row under the one it rules on, not in a modal: the editor is reading the
// report and goes on reading it after saving, and nothing here needs protected
// focus. Focus moves to the form's heading on open; the report moves it on.
//
// THE PREVIEW is the rule run against the current extract with every other
// rule kept (`rulePreview`), so the number is what the page will show after
// saving: every story with the tag, in this row or another, and those that
// inherit it from a Feature or Epic -- which is why it can exceed the row's
// count, and why the heading names the rule rather than the row's stories. It
// says when the rule changes nothing: every story with the tag already names
// a project, so the rule would never apply.

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import type { UnmatchedTagSet } from '@/domain/plan';
import { formatMD } from '@/lib/format';
import { SET_ASIDE, rulePreview, ruleTargets, suggestedTag } from './linksModel';
import type { PlansModel } from './plansModel';

export interface TagRuleFormProps {
  model: PlansModel;
  set: UnmatchedTagSet;
  onSave: (tag: string, projectName: string | null) => void;
  onCancel: () => void;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function TagRuleForm({ model, set, onSave, onCancel }: TagRuleFormProps) {
  const id = useId();
  const headRef = useRef<HTMLHeadingElement>(null);
  const [tag, setTag] = useState(() => suggestedTag(model, set.tags));
  const [target, setTarget] = useState('');

  useEffect(() => {
    headRef.current?.focus();
  }, []);

  const projectName = target === SET_ASIDE ? null : target;
  const preview = target === '' ? null : rulePreview(model, tag, projectName);

  return (
    <form
      className="pl-assign"
      aria-labelledby={`${id}-h`}
      onSubmit={(e) => {
        e.preventDefault();
        if (target !== '') onSave(tag, projectName);
      }}
    >
      <h4 className="pl-assign__h" id={`${id}-h`} tabIndex={-1} ref={headRef}>
        Make a tag rule
      </h4>

      {set.tags.length > 1 ? (
        <fieldset className="pl-assign__tags">
          <legend className="ui-field-label">Which tag names the project?</legend>
          {set.tags.map((t) => (
            <label key={t} className="pl-assign__tag">
              <input
                type="radio"
                name={`${id}-tag`}
                value={t}
                checked={t === tag}
                onChange={() => setTag(t)}
              />
              <span>{t}</span>
            </label>
          ))}
        </fieldset>
      ) : null}

      <div>
        <label className="ui-field-label" htmlFor={`${id}-to`}>
          Stories tagged “{tag}” count as
        </label>
        <select
          id={`${id}-to`}
          className="ui-select pl-assign__select"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="" disabled>
            Choose a project
          </option>
          {ruleTargets(model).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      <p className="pl-assign__note" aria-live="polite">
        {preview === null
          ? 'The rule covers every story with this tag, not only this row’s, in this extract and every later one. A story that already carries a project name keeps it.'
          : preview.stories === 0
            ? `No story changes in this extract: every story tagged “${tag}” already names a project.`
            : `Every story tagged “${tag}” ${projectName === null ? 'is set aside as not project work' : `counts under ${projectName}`}: ${plural(preview.stories, 'story', 'stories')}${preview.md > 0 ? `, ${formatMD(preview.md)},` : ''} in this extract, and later extracts too.`}
      </p>

      <div className="pl-assign__actions">
        <Button type="submit" variant="primary" size="sm" disabled={target === ''}>
          Save rule
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
