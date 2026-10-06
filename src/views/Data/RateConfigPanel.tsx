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
// holds a free string and `formatMoney` passes it straight to Intl, so a
// three-item list would be a constraint the app does not have and the one
// place it would bite is a tenant whose currency is not in it.

import type { RateConfig } from '@/domain/types';
import { useCommittedDraft } from '@/lib/useCommittedDraft';
import type { RateNumericKey } from '@/domain/generated';
import { useData } from '@/state/hooks';
import { useStore } from '@/state/store';
import { Panel } from './Panel';
import type { DataModel } from './dataModel';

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
  const { inputProps } = useCommittedDraft<number>({
    value,
    toDraft: String,
    parse: (d) => {
      const parsed = Number(d.trim());
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    },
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
          className={`ui-field num dcur__f${error ? ' ui-field--error' : ''}`}
          type="number"
          min={0}
          inputMode="decimal"
          aria-invalid={error ? true : undefined}
          aria-describedby={msgId}
          {...inputProps}
        />
      </span>
      <span
        id={msgId}
        className={`ui-field-help${error ? ' ui-field-help--error' : ''}`}
        role={error ? 'alert' : undefined}
      >
        {error ?? field.help}
      </span>
    </div>
  );
}

export function RateConfigPanel({ model }: { model: DataModel }) {
  const rateConfig = useData().rateConfig;
  const updateRateConfig = useStore((s) => s.updateRateConfig);

  const currency = useCommittedDraft<string>({
    value: rateConfig.currency,
    toDraft: (v) => v,
    parse: (d) => {
      const trimmed = d.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    onCommit: (next) => updateRateConfig({ currency: next }),
  });

  const threshold = useCommittedDraft<number>({
    value: rateConfig.baselineThresholdMD,
    toDraft: String,
    parse: (d) => {
      const parsed = Number(d);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    },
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
            className="ui-field ui-field--block"
            aria-describedby="rate-currency-h"
            {...currency.inputProps}
          />
          <span className="ui-field-help" id="rate-currency-h">
            Every money figure in the cockpit is formatted from this code.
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
            aria-describedby="rate-threshold-h"
            {...threshold.inputProps}
          />
          <span className="ui-field-help" id="rate-threshold-h">
            Man-days per quarter, across every project, before the quarter turns flex.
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
