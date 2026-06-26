import { usePeriod } from './PeriodProvider';
import './AppShell.css';

export interface PeriodOption {
  key: string;
  label: string;
}

export interface PeriodSelectorProps {
  /** Quarter options; a later task supplies real ones. Defaults to []. */
  options?: PeriodOption[];
}

/** Global quarter selector wired to the PeriodProvider. */
export function PeriodSelector({ options = [] }: PeriodSelectorProps) {
  const { selectedQuarterKey, setSelectedQuarterKey } = usePeriod();
  const empty = options.length === 0;

  return (
    <label className="period-selector">
      <span className="period-selector__label">Period</span>
      <select
        className="period-selector__select"
        aria-label="Selected quarter"
        disabled={empty}
        value={selectedQuarterKey ?? ''}
        onChange={(e) => setSelectedQuarterKey(e.target.value)}
      >
        {empty ? (
          <option value="">No quarters yet</option>
        ) : (
          <>
            {selectedQuarterKey === null && (
              <option value="" disabled>
                Select a quarter…
              </option>
            )}
            {options.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </>
        )}
      </select>
    </label>
  );
}

export default PeriodSelector;
