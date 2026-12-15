// The field family: a text input, a search input, and the label/help furniture
// they share with Select.
//
// WHY A COMPONENT AND NOT JUST A CLASS. The label/control/message relationship
// is the part that is always got wrong by hand, and it is not decoration: a
// help line that is not referenced by `aria-describedby` is invisible to the
// reader who most needs it, and an error message announced as ordinary prose
// arrives at whatever point the reader happens to reach it. Four screens in
// this app hand-roll a `<label>` + `<input>` pair and none of them wires the
// description. ui.css carries the visual argument — the short version is that
// every text-like control in the app drew its boundary in --c-border, which is
// 1.23:1, where WCAG 1.4.11 asks 3:1 of exactly that boundary.
//
// SEVEN STATES, AND THREE OF THEM ARE PROPS RATHER THAN SELECTORS. Default,
// hover, focus and active belong to the browser; `disabled`, `loading` and
// `error` are things the application knows and the DOM has to be told about,
// so they are props here and `:disabled`, `[aria-busy]` and `[aria-invalid]`
// there. No `is-` class carries a state a standard ARIA attribute already
// names — the attribute is what assistive technology reads, and a second
// class saying the same thing is a second thing to forget.
//
// READ-ONLY IS DELIBERATELY NOT A STATE. A value with nothing to type into is
// not a field; rendering it as a greyed input promises "you may edit this
// later", which is false. Render the text.

import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { SearchIcon } from './icons';

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'size'>;

export interface FieldProps extends NativeInput {
  /** The visible label. Omit only when `aria-label` is supplied instead. */
  label?: ReactNode;
  /** Steady guidance under the control. Replaced by `error` when there is one. */
  help?: ReactNode;
  /**
   * The message that says what is wrong.
   *
   * IT REPLACES THE HELP LINE RATHER THAN STACKING UNDER IT. Two lines of small
   * print under one control is how a reader stops reading either, and the help
   * text is advice about a field they have already filled in wrongly — it has
   * had its chance.
   */
  error?: ReactNode;
  /** The value is being fetched or written. Marks the control busy. */
  loading?: boolean;
  size?: 'sm' | 'md';
  /** Fill the available width. */
  block?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Field({
  label,
  help,
  error,
  loading = false,
  size = 'md',
  block = false,
  className,
  type = 'text',
  disabled,
  ...rest
}: FieldProps) {
  const base = useId();
  const inputId = `${base}-input`;
  const messageId = `${base}-msg`;
  const hasMessage = Boolean(error || help);

  const classes = [
    'ui-field',
    size !== 'md' ? `ui-field--${size}` : '',
    block ? 'ui-field--block' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const control = (
    <input
      id={inputId}
      type={type}
      className={classes}
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      aria-busy={loading || undefined}
      aria-describedby={hasMessage ? messageId : undefined}
      {...rest}
    />
  );

  return (
    <>
      {label ? (
        <label className="ui-field-label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      {/* THE MARK WRAPS ONLY THE CONTROL, not the label and not the message.
          `.ui-search` is a positioning context, and a label absolutely
          positioned against it would sit on top of the input. */}
      {type === 'search' ? (
        <span className={`ui-search${block ? ' ui-search--block' : ''}`}>
          <span className="ui-search__mark" aria-hidden="true">
            <SearchIcon />
          </span>
          {control}
        </span>
      ) : (
        control
      )}
      {/* THE REGION IS ALWAYS RENDERED and only its text comes and goes. A
          live region that mounts already holding its text is often not
          announced; one already in the DOM announces the insertion. role="alert"
          mounts with its text, so this is a polite region instead. aria-live is
          on from the first render, because switching it on in the same commit
          as the error text is the mount-with-text case again; static help never
          changes, so it is never announced on its own. NO role="status": that
          would put one status role per field on every page, and make the
          app's one real status region (Announcer) ambiguous to find. The
          control points at it with aria-describedby and carries aria-invalid. */}
      <span
        id={messageId}
        className={`ui-field-help${error ? ' ui-field-help--error' : ''}`}
        aria-live="polite"
        style={hasMessage ? undefined : { marginTop: 0 }}
      >
        {error ?? help}
      </span>
    </>
  );
}

/**
 * A field with a leading search mark.
 *
 * `type="search"` RATHER THAN `type="text"`, which is what gives a keyboard
 * user Escape-to-clear and a touch keyboard its search key. The browser's own
 * clear affordance is left alone: drawing one means measuring it in both
 * themes and keeping it in step, and the native one already works.
 */
export function SearchField(props: FieldProps) {
  return <Field {...props} type="search" />;
}

export default Field;
