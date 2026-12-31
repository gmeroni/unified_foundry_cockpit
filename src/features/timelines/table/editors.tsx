'use client';

/**
 * Inline cell editors (design.md section 5.5). One component per kind, chosen by
 * `CellEditor`. Every editor:
 *   * commits on Enter (IME-safe), Tab or blur, cancels on Esc;
 *   * never moves focus out of the grid on commit: it reports an EditOutcome and
 *     the pane puts focus back on the cell;
 *   * stays open when the commit is refused, with the typed text intact, so the
 *     person can fix it (the pane shows the sentence on the cell).
 *
 * A REFUSED COMMIT RE-ARMS THE EDITOR. `attempt` marks the editor settled only
 * after a successful commit, so a second Enter after fixing the text works and a
 * blur that follows a successful Enter does not commit twice.
 */

import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { DateInput } from '../ui/DateInput';
import { PersonPicker } from '../ui/PersonPicker';
import { StatusMenu } from '../ui/StatusMenu';
import type { RowEntry } from '../board/rowModel';
import {
  effortOptions,
  MAX_TAGS,
  parseAdo,
  parseEffortValue,
  parseTags,
  snapPct,
  stepPct,
} from './columns';
import type { ColumnKey } from '@/features/timelines/state';
import { REFUSAL } from '@/features/timelines/state/ops';
import type { EditOutcome, GridCtx } from './gridTypes';

export interface EditorProps {
  col: ColumnKey;
  entry: RowEntry;
  ctx: GridCtx;
  /** A printable character that opened the editor and replaces the value. */
  initial: string | null;
  onDone(outcome: EditOutcome): void;
  /** Id of the element carrying the refusal sentence, when there is one. */
  describedBy: string | undefined;
  error: string | null;
  /** The editor was opened by a pointer click: a picker opens at once. */
  pointer?: boolean;
}

function useSettle(): (run: () => boolean) => void {
  const settled = useRef(false);
  return (run) => {
    if (settled.current) return;
    if (run()) settled.current = true;
  };
}

function leaving(e: { relatedTarget: EventTarget | null; currentTarget: Element }): boolean {
  const next = e.relatedTarget;
  return !(next instanceof Node && e.currentTarget.contains(next));
}

interface TextEditorProps {
  initialText: string;
  /** Select the whole value on focus (an edit that starts from the stored value). */
  selectAll: boolean;
  label: string;
  inputMode?: 'text' | 'numeric';
  maxLength?: number;
  align?: 'left' | 'right';
  /** Return true when the commit succeeded (or nothing changed). */
  submit(text: string): boolean;
  onDone(outcome: EditOutcome): void;
  describedBy: string | undefined;
  invalid: boolean;
  onInput(): void;
}

function TextEditor({
  initialText,
  selectAll,
  label,
  inputMode = 'text',
  maxLength,
  align = 'left',
  submit,
  onDone,
  describedBy,
  invalid,
  onInput,
}: TextEditorProps) {
  const [text, setText] = useState(initialText);
  const attempt = useSettle();

  const finish = (outcome: EditOutcome): void => {
    attempt(() => {
      if (!submit(text)) return false;
      onDone(outcome);
      return true;
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      finish('commit');
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onDone('cancel');
    } else if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      finish(e.shiftKey ? 'prev' : 'next');
    }
  };

  return (
    <input
      type="text"
      className={`tl-editor__input focus-ring-field${align === 'right' ? ' is-right' : ''}`}
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      inputMode={inputMode}
      maxLength={maxLength}
      autoComplete="off"
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      value={text}
      onFocus={(e) => {
        const el = e.currentTarget;
        if (selectAll) el.select();
        else el.setSelectionRange(el.value.length, el.value.length);
      }}
      onChange={(e) => {
        setText(e.target.value);
        onInput();
      }}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!leaving(e)) return;
        attempt(() => {
          if (!submit(text)) return false;
          onDone('blur');
          return true;
        });
      }}
    />
  );
}

function PctEditor({ entry, ctx, initial, onDone, describedBy, error, col }: EditorProps) {
  const start = Math.round(entry.row.pct);
  const [text, setText] = useState(initial ?? String(start));
  const attempt = useSettle();
  const current = (): number => {
    const n = Number(text.replace('%', '').trim());
    return Number.isFinite(n) ? n : start;
  };

  const submit = (): boolean => {
    const typed = Number(text.replace('%', '').trim());
    const snapped = text.trim() === '' || !Number.isFinite(typed) ? null : snapPct(typed);
    if (snapped === null) {
      ctx.refuse(entry.row.id, col, 'Use a value from 0 to 100.');
      return false;
    }
    if (snapped === entry.row.pct) return true;
    return ctx.commit(entry.row.id, col, 'pct', snapped).ok;
  };
  const finish = (outcome: EditOutcome): void =>
    attempt(() => {
      if (!submit()) return false;
      onDone(outcome);
      return true;
    });

  const bump = (delta: number): void => {
    setText(String(stepPct(current(), delta)));
    ctx.clearError();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        bump(5);
        return;
      case 'ArrowDown':
        e.preventDefault();
        bump(-5);
        return;
      case 'PageUp':
        e.preventDefault();
        bump(25);
        return;
      case 'PageDown':
        e.preventDefault();
        bump(-25);
        return;
      case 'Home':
        e.preventDefault();
        setText('0');
        return;
      case 'End':
        e.preventDefault();
        setText('100');
        return;
      case 'Enter':
        if (e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        finish('commit');
        return;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        onDone('cancel');
        return;
      case 'Tab':
        e.preventDefault();
        e.stopPropagation();
        finish(e.shiftKey ? 'prev' : 'next');
    }
  };

  return (
    <span
      className="tl-stepper"
      onBlur={(e) => {
        if (!leaving(e)) return;
        attempt(() => {
          if (!submit()) return false;
          onDone('blur');
          return true;
        });
      }}
    >
      <button
        type="button"
        tabIndex={-1}
        className="tl-stepper__btn focus-ring-inset"
        aria-label="Decrease by 5"
        onClick={() => bump(-5)}
      >
        {'\u2212'}
      </button>
      <input
        type="text"
        inputMode="numeric"
        className="tl-editor__input focus-ring-field is-right"
        aria-label="% done"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        value={text}
        onFocus={(e) => {
          if (initial === null) e.currentTarget.select();
        }}
        onChange={(e) => {
          setText(e.target.value);
          ctx.clearError();
        }}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        tabIndex={-1}
        className="tl-stepper__btn focus-ring-inset"
        aria-label="Increase by 5"
        onClick={() => bump(5)}
      >
        +
      </button>
    </span>
  );
}

function EffortEditor({ entry, ctx, onDone, col }: EditorProps) {
  const current = entry.row.effortTenths;
  const options = effortOptions(current);
  const attempt = useSettle();
  return (
    <select
      className="ui-select ui-select--sm tl-editor__select focus-ring-field"
      aria-label="Effort MD"
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      value={current === null ? '' : String(current)}
      onChange={(e) =>
        attempt(() => {
          const v = parseEffortValue(e.target.value);
          if (!ctx.commit(entry.row.id, col, 'effortTenths', v).ok) return false;
          onDone('commit');
          return true;
        })
      }
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onDone('cancel');
        } else if (e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          onDone(e.shiftKey ? 'prev' : 'next');
        } else if (e.key === 'Enter') {
          // Enter on a closed select confirms the value it shows.
          e.preventDefault();
          e.stopPropagation();
          onDone('cancel');
        }
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function TagsEditor({ entry, ctx, onDone, col, describedBy, error }: EditorProps) {
  const [tags, setTags] = useState<string[]>(entry.row.tags);
  const [text, setText] = useState('');
  const attempt = useSettle();
  const listId = `tags-${entry.row.id}`;

  /** Chips with the pending text folded in; null when it would pass the limit. */
  const withPending = (): string[] | null => {
    const merged = parseTags([...tags, ...text.split(';')].join(';'));
    if (merged.length > MAX_TAGS) return null;
    return merged;
  };

  const submit = (): boolean => {
    const merged = withPending();
    if (!merged) {
      ctx.refuse(entry.row.id, col, 'A row holds up to 50 tags.');
      return false;
    }
    const same =
      merged.length === entry.row.tags.length && merged.every((t, i) => t === entry.row.tags[i]);
    if (same) return true;
    return ctx.commit(entry.row.id, col, 'tags', merged).ok;
  };
  const finish = (outcome: EditOutcome): void =>
    attempt(() => {
      if (!submit()) return false;
      onDone(outcome);
      return true;
    });

  const addPending = (): void => {
    const merged = withPending();
    if (merged) {
      setTags(merged);
      setText('');
    } else {
      ctx.refuse(entry.row.id, col, 'A row holds up to 50 tags.');
    }
  };

  return (
    <span
      className="tl-tags-editor"
      onBlur={(e) => {
        if (!leaving(e)) return;
        attempt(() => {
          if (!submit()) return false;
          onDone('blur');
          return true;
        });
      }}
    >
      {tags.map((t) => (
        <span key={t} className="tl-chip">
          {t}
        </span>
      ))}
      <input
        type="text"
        className="tl-editor__input focus-ring-field"
        aria-label="Tags"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        list={listId}
        autoComplete="off"
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        value={text}
        onChange={(e) => {
          const v = e.target.value;
          if (v.includes(';')) {
            const merged = parseTags([...tags, ...v.split(';')].join(';'));
            if (merged.length > MAX_TAGS) {
              ctx.refuse(entry.row.id, col, 'A row holds up to 50 tags.');
              return;
            }
            setTags(merged);
            setText('');
          } else {
            setText(v);
          }
          ctx.clearError();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            if (text.trim() !== '') addPending();
            else finish('commit');
          } else if (e.key === 'Backspace' && text === '' && tags.length > 0) {
            setTags(tags.slice(0, -1));
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onDone('cancel');
          } else if (e.key === 'Tab') {
            e.preventDefault();
            e.stopPropagation();
            finish(e.shiftKey ? 'prev' : 'next');
          }
        }}
      />
      <datalist id={listId}>
        {ctx.tagSuggestions.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </span>
  );
}

export function CellEditor(props: EditorProps) {
  const { col, entry, ctx, initial, onDone, describedBy, error, pointer = false } = props;
  const row = entry.row;
  switch (col) {
    case 'name':
      return (
        <TextEditor
          initialText={initial ?? row.name}
          selectAll={initial === null}
          label="Name"
          maxLength={255}
          describedBy={describedBy}
          invalid={error !== null}
          onInput={ctx.clearError}
          onDone={onDone}
          submit={(t) => {
            const name = t.trim();
            if (name === '') {
              ctx.refuse(row.id, col, 'Every row needs a name.');
              return false;
            }
            if (name === row.name) return true;
            return ctx.commit(row.id, col, 'name', name).ok;
          }}
        />
      );
    case 'start':
    case 'end': {
      const f: 'start' | 'end' = col;
      // End never before Start (RQ-0014): the calendar opens on Start and greys
      // the days before it. A milestone collapses both dates, so no minimum.
      const min = f === 'end' && !row.milestone ? row.start : null;
      return (
        <DateInput
          value={row[f]}
          min={min}
          openAt={min}
          minMessage={REFUSAL.endBeforeStart}
          format={ctx.dateFormat}
          mask={ctx.mask}
          label={f === 'start' ? 'Start' : 'End'}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          initialText={initial}
          defaultOpen={pointer}
          error={error}
          onCommit={(v) => {
            if (v === row[f]) {
              onDone('commit');
              return;
            }
            if (ctx.commit(row.id, col, f, v).ok) onDone('commit');
          }}
        />
      );
    }
    case 'status':
      return (
        <StatusMenu
          status={entry.d.status}
          auto={entry.d.auto}
          override={row.statusOverride}
          leaf={entry.leaf}
          label="Status"
          late={entry.d.late}
          defaultOpen
          onClosed={() => onDone('cancel')}
          onPick={(p) => {
            if (p.status !== undefined && p.status !== row.status) {
              ctx.commit(row.id, col, 'status', p.status);
            } else if (p.statusOverride !== undefined && p.statusOverride !== row.statusOverride) {
              ctx.commit(row.id, col, 'statusOverride', p.statusOverride);
            }
          }}
        />
      );
    case 'owner':
    case 'coOwner': {
      const f: 'ownerId' | 'coOwnerId' = col === 'owner' ? 'ownerId' : 'coOwnerId';
      return (
        <PersonPicker
          value={row[f]}
          label={col === 'owner' ? 'Owner' : 'Co-owner'}
          defaultOpen
          exclude={col === 'coOwner' ? row.ownerId : null}
          onClosed={() => onDone('cancel')}
          onChange={(id) => {
            if (id !== row[f]) ctx.commit(row.id, col, f, id);
          }}
        />
      );
    }
    case 'pct':
      return <PctEditor {...props} />;
    case 'effort':
      return <EffortEditor {...props} />;
    case 'tags':
      return <TagsEditor {...props} />;
    case 'ado':
      return (
        <TextEditor
          initialText={initial ?? (row.adoId === null ? '' : String(row.adoId))}
          selectAll={initial === null}
          label="ADO id"
          inputMode="numeric"
          align="right"
          describedBy={describedBy}
          invalid={error !== null}
          onInput={ctx.clearError}
          onDone={onDone}
          submit={(t) => {
            const id = parseAdo(t);
            if (id === undefined) {
              ctx.refuse(row.id, col, 'ADO ids are whole numbers.');
              return false;
            }
            if (id === row.adoId) return true;
            if (id !== null) {
              const owner = ctx.adoOwner(id, row.id);
              if (owner) {
                ctx.refuse(
                  row.id,
                  col,
                  `ADO id ${id} is already used by #${owner.num} ${owner.name}.`,
                );
                return false;
              }
            }
            return ctx.commit(row.id, col, 'adoId', id).ok;
          }}
        />
      );
    default:
      return null;
  }
}
