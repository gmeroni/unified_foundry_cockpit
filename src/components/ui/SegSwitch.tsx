// SegSwitch — a segmented control that swaps one view of a page for another.
//
// THE CLASSES ALREADY EXISTED (`.seg-switch`, styles/recipes.css) and the
// Roadmap spells them out inline; this is the component for the case that
// inline copy declined on purpose. The Roadmap's switch is a group of pressed
// buttons because its two options re-draw one field — "not tabs: there are no
// panels, so tab roles promise a keyboard pattern this does not have". The Team
// page's switch has panels: each option replaces the whole body under it. That
// is a tablist, so this component takes the tab pattern in full or not at all.
//
// THE TAB PATTERN IS THE KEYBOARD CONTRACT. One tab stop for the whole control
// (roving tabindex: the selected option is 0, the rest -1), arrows move AND
// select (automatic activation, because the panels are already rendered from
// state and switching costs nothing), Home and End jump to the ends, and the
// selected tab names its panel through `aria-controls` when the caller says
// which element that is. Left/Right wrap, as the APG tabs example does.
//
// IT HOLDS NO STATE. The caller owns `value`, which is what lets the Team page
// keep it in the URL.

import { useRef, type KeyboardEvent } from 'react';

export interface SegSwitchOption {
  value: string;
  label: string;
}

export interface SegSwitchProps {
  /** The tablist's accessible name. A switch with no name is an unlabelled group of buttons. */
  label: string;
  options: SegSwitchOption[];
  value: string;
  onChange: (value: string) => void;
  /** The id of the element the options switch. Set on the selected tab only. */
  panelId?: string;
}

export function SegSwitch({ label, options, value, onChange, panelId }: SegSwitchProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  // A value matching no option would leave every tab at -1 and the control
  // unreachable by keyboard; the first option takes the stop instead.
  const hasSelected = options.some((o) => o.value === value);

  const move = (to: number) => {
    const next = options[(to + options.length) % options.length];
    if (!next) return;
    onChange(next.value);
    refs.current[(to + options.length) % options.length]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault();
        move(index + 1);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        move(index - 1);
        break;
      case 'Home':
        e.preventDefault();
        move(0);
        break;
      case 'End':
        e.preventDefault();
        move(options.length - 1);
        break;
    }
  };

  return (
    <div className="seg-switch" role="tablist" aria-label={label}>
      {options.map((o, i) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={selected ? panelId : undefined}
            tabIndex={selected || (!hasSelected && i === 0) ? 0 : -1}
            className={`seg-switch__opt${selected ? ' is-active' : ''}`}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export default SegSwitch;
