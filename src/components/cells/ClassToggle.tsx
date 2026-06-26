import type { ResourceClass } from '../../domain/types';
import './cells.css';

export interface ClassToggleProps {
  value: ResourceClass;
  onChange: (v: ResourceClass) => void;
  disabled?: boolean;
}

const OPTIONS: ResourceClass[] = ['Baseline', 'Flex'];

/** Two-option segmented toggle for 'Baseline' | 'Flex'. */
export function ClassToggle({
  value,
  onChange,
  disabled = false,
}: ClassToggleProps) {
  return (
    <div className="class-toggle" role="group" aria-label="Resource class">
      {OPTIONS.map((opt) => (
        <button
          key={opt}
          type="button"
          className="class-toggle__opt"
          data-class={opt}
          aria-pressed={value === opt}
          disabled={disabled}
          onClick={() => {
            if (opt !== value) onChange(opt);
          }}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}

export default ClassToggle;
