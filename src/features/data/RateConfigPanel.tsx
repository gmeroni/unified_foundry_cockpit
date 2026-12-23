// 02 · Rate card — the app's money knobs.
//
// TWO FIELDSETS AND NOT THREE GROUPS OF LABELS. The flex rates come in two
// eras and the era is decided by a DATE (domain/rates.ts, RATE_CUTOFF_ISO),
// which is the one fact the old panel's "Flex tiers — old projects" never
// said: a reader could not tell what made a project old. A <fieldset> with the
// cutoff in its <legend> says it once per group, and it is also the markup a
// screen reader needs to know that "Simple" appears twice meaning two things.
//
// THE THRESHOLD'S HELP TEXT IS NOT THE MOCKUP'S. The board says "man-days of
// one skill on one project before flex"; engine/cost.ts's header says the
// budget is per CALENDAR QUARTER, accumulated across projects in project
// order, with a hard cutoff once it is crossed. Three differences, all of them
// the kind a delivery lead would price a quarter on.
//
// NO SELECT FOR THE CURRENCY. The board offers EUR / USD / GBP; the store
// holds a free string, so a three-item list would be a constraint the app does
// not have. The field is a three-letter box upper-cased as you type, with the
// browser's own ISO list as a <datalist>, and a code Intl would throw on is
// refused here with a reason. `formatMoney` falls back to '<CODE> <number>'
// for a bad code already stored, so a bad value can never hide this field.
//
// EMPTY IS A REFUSAL, NOT ZERO. Number('') is 0, so a cleared rate used to
// commit a free day. Every number here is `required` and parseRequired says
// why it was refused. The reason is shown beside the field and announced once,
// through the app's persistent live region (useCommittedDraft -> announce).

import { useId, useState } from 'react';
import type { RateConfig } from '@/domain/types';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import type { RateNumericKey } from '@/domain/generated';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import { Panel } from './Panel';
import { currencyProblem, type DataModel } from './dataModel';

// The ISO list the browser knows, for the currency field's suggestions. Absent
// on older engines, where the field is simply a free three-letter box.
function currencyCodes(): string[] {
  const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
  try {
    return supported ? supported('currency') : [];
  } catch {
    return [];
  }
}
const CURRENCY_CODES = currencyCodes();

/**
 * Parse a number field that must not be empty. Number('') is 0, so an emptied
 * box used to commit zero; an empty or non-numeric or negative draft is now a
 * refusal with a reason, and the committed value stays.
 */
function requiredProblem(draft: string, what: string): string | null {
  const trimmed = draft.trim();
  if (trimmed === '') return `Enter ${what}. Nothing was saved.`;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return `${what[0].toUpperCase()}${what.slice(1)} must be zero or more. Nothing was saved.`;
  }
  return null;
}

function parseRequired(draft: string, what: string, setReason: (r: string | null) => void) {
  const problem = requiredProblem(draft, what);
  setReason(problem);
  return problem === null ? Number(draft.trim()) : null;
}

function currencyReasonOf(draft: string): string | null {
  const code = draft.trim().toUpperCase();
  const problem = code === '' ? 'Enter a currency code such as EUR.' : currencyProblem(code);
  return problem === null ? null : `${problem} Nothing was saved.`;
}

type RateField = {
  key: RateNumericKey;
  label: string;
  help: string;
  money?: boolean;
};

const FLEX_FIELDS: ReadonlyArray<RateField> = [
  {
    key: 'flexSimpleRate',
    label: 'Flex simple',
    help: 'Per day, for skills not marked premium flex.',
    money: true,
  },
  {
    key: 'flexPremiumRate',
    label: 'Flex premium',
    help: 'Per day, for skills marked premium flex.',
    money: true,
  },
];

const NEW_FLEX_FIELDS: ReadonlyArray<RateField> = [
  {
    key: 'newFlexSimpleRate',
    label: 'Flex simple',
    help: 'Per day, for skills not marked premium flex.',
    money: true,
  },
  {
    key: 'newFlexPremiumRate',
    label: 'Flex premium',
    help: 'Per day, for skills marked premium flex.',
    money: true,
  },
];

interface MoneyFieldProps {
  field: RateField;
  value: number;
  symbol: string;
  error?: string;
  onCommit: (next: number) => void;
}

/**
 * CurrencyField: a prefix box, a right-aligned amount.
 *
 * NOT `components/ui/MoneyInput`, and the reason is an accessibility one
 * rather than a stylistic one. MoneyInput takes an `ariaLabel` and no `id` and
 * no `aria-describedby`, so a `<label for>` beside it points at nothing and
 * its help line — which on this panel is sometimes the sentence explaining why
 * the rate is wrong — is not announced with the control at all. Every other
 * field on this screen is a labelled, described `.ui-field`; this one is too.
 * MoneyInput's idle formatting is what is given up, and the prefix box is what
 * replaces it: the currency is on screen either way.
 */
function MoneyField({ field, value, symbol, error, onCommit }: MoneyFieldProps) {
  const id = `rate-${field.key}`;
  const msgId = `${id}-m`;
  const [reason, setReason] = useState<string | null>(null);
  const shown = reason ?? error;
  const { inputProps } = useCommittedDraft<number>({
    value,
    toDraft: String,
    parse: (d) => parseRequired(d, `a ${field.label.toLowerCase()} rate`, setReason),
    invalidMessage: (d) =>
      requiredProblem(d, `a ${field.label.toLowerCase()} rate`) ?? 'Not saved.',
    onCommit,
  });

  return (
    <div className="dfield">
      <label className="ui-field-label" htmlFor={id}>
        {field.label}
      </label>
      <span className="dcur">
        {/* aria-hidden: the symbol is in the field's own help line and in
            every figure the cockpit prints. Read out here it becomes a
            character announced before the number, every field, five times. */}
        <span className="dcur__p" aria-hidden="true">
          {symbol}
        </span>
        <input
          id={id}
          className={`ui-field num dcur__f${shown ? ' ui-field--error' : ''}`}
          type="number"
          min={0}
          inputMode="decimal"
          required
          aria-invalid={shown ? true : undefined}
          aria-describedby={msgId}
          {...inputProps}
          onChange={(e) => {
            setReason(null);
            inputProps.onChange(e);
          }}
        />
      </span>
      {/* The reason is announced once, by useCommittedDraft through
          components/announce (a live region that is always in the DOM); this
          line is the visible copy and carries no live role of its own. */}
      <span id={msgId} className={`ui-field-help${shown ? ' ui-field-help--error' : ''}`}>
        {shown ?? field.help}
      </span>
    </div>
  );
}

export function RateConfigPanel({ model }: { model: DataModel }) {
  const rateConfig = useData().rateConfig;
  const updateRateConfig = useStore((s) => s.updateRateConfig);

  const listId = useId();
  const [currencyReason, setCurrencyReason] = useState<string | null>(null);
  const [thresholdReason, setThresholdReason] = useState<string | null>(null);

  // The server is deliberately NOT told to refuse a bad code: a store whose
  // current value failed a new rule would refuse every save. A bad stored code
  // is survivable (formatMoney falls back), and this field is how it gets fixed.
  const currency = useCommittedDraft<string>({
    value: rateConfig.currency,
    toDraft: (v) => v,
    parse: (d) => {
      const reason = currencyReasonOf(d);
      setCurrencyReason(reason);
      return reason === null ? d.trim().toUpperCase() : null;
    },
    invalidMessage: (d) => currencyReasonOf(d) ?? 'Not saved.',
    onCommit: (next) => updateRateConfig({ currency: next }),
  });

  const threshold = useCommittedDraft<number>({
    value: rateConfig.baselineThresholdMD,
    toDraft: String,
    parse: (d) => parseRequired(d, 'the baseline pool', setThresholdReason),
    invalidMessage: (d) => requiredProblem(d, 'the baseline pool') ?? 'Not saved.',
    onCommit: (next) => updateRateConfig({ baselineThresholdMD: next }),
  });

  const commit = (key: keyof RateConfig) => (next: number) =>
    updateRateConfig({ [key]: next } as Partial<RateConfig>);

  const errorFor = (key: keyof RateConfig): string | undefined =>
    model.issues.find((i) => i.field === key)?.detail;

  return (
    <Panel
      id="rates"
      description={
        <>
          A quarter bills at the baseline rate until its automatic effort crosses the pool below.
          The project that crosses it, and every project after it that quarter, bills flex — premium
          where the skill is marked premium flex, simple where it is not. Projects created before{' '}
          {model.rateCutoff} keep the older pair of flex rates.
        </>
      }
      footnote={model.rateFootnote}
    >
      <div className="dgrid dgrid--3">
        <div className="dfield">
          <label className="ui-field-label" htmlFor="rate-currency">
            Currency
          </label>
          <input
            id="rate-currency"
            className={`ui-field ui-field--block${currencyReason ? ' ui-field--error' : ''}`}
            aria-describedby="rate-currency-h"
            aria-invalid={currencyReason ? true : undefined}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            required
            maxLength={3}
            pattern="[A-Za-z]{3}"
            list={CURRENCY_CODES.length > 0 ? listId : undefined}
            {...currency.inputProps}
            onChange={(e) => {
              setCurrencyReason(null);
              currency.inputProps.onChange({ target: { value: e.target.value.toUpperCase() } });
            }}
          />
          {CURRENCY_CODES.length > 0 ? (
            <datalist id={listId}>
              {CURRENCY_CODES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          ) : null}
          <span
            className={`ui-field-help${currencyReason ? ' ui-field-help--error' : ''}`}
            id="rate-currency-h"
          >
            {currencyReason ?? 'Every money figure in the cockpit is formatted from this code.'}
          </span>
        </div>

        <div className="dfield">
          <label className="ui-field-label" htmlFor="rate-threshold">
            Baseline pool
          </label>
          <input
            id="rate-threshold"
            className="ui-field ui-field--block num"
            type="number"
            min={0}
            required
            aria-describedby="rate-threshold-h"
            aria-invalid={thresholdReason ? true : undefined}
            {...threshold.inputProps}
            onChange={(e) => {
              setThresholdReason(null);
              threshold.inputProps.onChange(e);
            }}
          />
          <span
            className={`ui-field-help${thresholdReason ? ' ui-field-help--error' : ''}`}
            id="rate-threshold-h"
          >
            {thresholdReason ??
              'Man-days per quarter, across every project, before the quarter turns flex.'}
          </span>
        </div>

        <MoneyField
          field={{
            key: 'baselineRate',
            label: 'Baseline rate',
            help: 'Per day, charged for every man-day inside the pool.',
          }}
          value={rateConfig.baselineRate}
          symbol={model.symbol}
          error={errorFor('baselineRate')}
          onCommit={commit('baselineRate')}
        />
      </div>

      <div className="dsets">
        <fieldset className="dset">
          <legend>Flex · projects created before {model.rateCutoff}</legend>
          <div className="dgrid dgrid--2">
            {FLEX_FIELDS.map((f) => (
              <MoneyField
                key={f.key}
                field={f}
                value={rateConfig[f.key]}
                symbol={model.symbol}
                error={errorFor(f.key)}
                onCommit={commit(f.key)}
              />
            ))}
          </div>
        </fieldset>

        <fieldset className="dset">
          <legend>Flex · projects created from {model.rateCutoff}</legend>
          <div className="dgrid dgrid--2">
            {NEW_FLEX_FIELDS.map((f) => (
              <MoneyField
                key={f.key}
                field={f}
                value={rateConfig[f.key]}
                symbol={model.symbol}
                error={errorFor(f.key)}
                onCommit={commit(f.key)}
              />
            ))}
          </div>
        </fieldset>
      </div>
    </Panel>
  );
}

export default RateConfigPanel;
