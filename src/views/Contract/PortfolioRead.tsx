// The soft band: the split, the quarter strip, and the portfolio ledger in
// both of its bases.
//
// TWO TABLES IN ONE CARD, AND THAT IS THE ARGUMENT OF THE SCREEN RATHER THAN A
// LAYOUT CHOICE. The app holds two euro figures for the same work — the client
// ESTIMATE the contract is written in, and the internal FTE × rate COST the
// funding table splits — and the old view printed one at the top of the page
// and the other at the bottom with nothing between them. Side by side, each
// footing to its own total, each with the identity written underneath it in
// words, the divergence becomes a reading instead of an ambush.
//
// THE CAPTION GOES INSIDE THE CARD, UNDER ITS OWN TABLE. `Band` deliberately
// does not style the figures slot; this is where the footing sentence has to
// live, because a reader who can check one arithmetic claim on a screen stops
// auditing the rest of it — and two tables need two claims, not one summary.
//
// EVERY CAPTION IS COMPUTED. "€A + €B = €C" written by hand over a live table
// is the most dangerous thing on this page: it looks right in every
// screenshot. contractModel.ts derives the identities beside the figures they
// claim about and contractModel.test.ts pins them.

import { Band, Banner } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { thousands, type ContractModel, type QuarterLine } from './contractModel';

export interface PortfolioReadProps {
  model: ContractModel;
}

/** A part of a whole as a 0..100 width, and 0 when the whole is zero. */
const pctOf = (part: number, whole: number): number =>
  whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;

function QuarterChips({ quarters }: { quarters: QuarterLine[] }) {
  return (
    <span className="ct-qs">
      {quarters.map((q) => (
        <span
          key={q.quarterKey}
          className={'ct-q' + (q.unsigned > 0 ? ' ct-q--pipe' : '')}
          title={
            q.unsigned > 0
              ? `${q.quarterKey}: ${q.covered} of ${q.parts} project-quarters on a Work Order`
              : `${q.quarterKey}: every project-quarter on a Work Order`
          }
        >
          {q.quarterKey}
        </span>
      ))}
    </span>
  );
}

/** One of the two ledgers. Same shape, different basis — see the card below. */
interface LedgerProps {
  caption: string;
  shareHeader: string;
  rows: { label: string; cells: number[]; total: number; negative?: boolean }[];
  footLabel: string;
  footCells: number[];
  footTotal: number;
  quarters: QuarterLine[];
  showTotal: boolean;
  /** The two segments of the share bar, as a fraction of their own sum. */
  split: { solid: number; hatched: number };
  splitLabels: [string, string] | null;
  className?: string;
}

function Ledger(p: LedgerProps) {
  const whole = p.split.solid + p.split.hatched;
  return (
    <table className={`num ct-led${p.className ? ` ${p.className}` : ''}`}>
      <caption className="ct-led__cap">
        <span className="ct-led__capin">
          {p.caption}
          {/* "THOUSANDS OF EURO", NOT "€k". The unit belongs in the caption so
              every cell can drop its symbol, but a literal `€k` is a euro
              figure as far as e2e/money.spec.ts's scanner is concerned — it
              matched `€k` as a malformed amount and put it in the ordered
              pin. The words say the same thing and are not a figure. */}
          <span className="ct-led__unit">Thousands of euro</span>
        </span>
      </caption>
      <thead>
        <tr>
          <th scope="col">Basis</th>
          {p.quarters.map((q) => (
            <th key={q.quarterKey} scope="col">
              {q.quarterKey}
            </th>
          ))}
          {p.showTotal && <th scope="col">Total</th>}
          <th scope="col" className="ct-led__sharecol">
            {p.shareHeader}
          </th>
        </tr>
      </thead>
      <tbody>
        {p.rows.map((row, i) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            {row.cells.map((v, j) => (
              <td
                key={p.quarters[j].quarterKey}
                className={row.negative && v > 0 ? 'ct-neg' : undefined}
              >
                {thousands(v)}
              </td>
            ))}
            {p.showTotal && (
              <td className={row.negative && row.total > 0 ? 'ct-neg' : undefined}>
                {thousands(row.total)}
              </td>
            )}
            {/* ONE CELL SPANNING BOTH ROWS. The bar belongs to the PAIR, not
                to either half of it; a bar in each row draws the same
                proportion twice and invites a comparison of two things that
                are two halves of one. */}
            {i === 0 && (
              <td rowSpan={p.rows.length} className="ct-led__share">
                <span className="ct-bar ct-bar--lg" aria-hidden="true">
                  <i style={{ width: `${pctOf(p.split.solid, whole)}%` }} />
                  <i
                    className="ct-bar__pipe"
                    style={{ width: `${pctOf(p.split.hatched, whole)}%` }}
                  />
                </span>
                <span className="ct-led__sharek">
                  {whole > 0 && p.splitLabels ? (
                    <>
                      <span>
                        {Math.round(pctOf(p.split.solid, whole))}% {p.splitLabels[0]}
                      </span>
                      <span className="ct-neg">
                        {Math.round(pctOf(p.split.hatched, whole))}% {p.splitLabels[1]}
                      </span>
                    </>
                  ) : (
                    <span className="ct-nil">Nothing to split</span>
                  )}
                </span>
              </td>
            )}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">{p.footLabel}</th>
          {p.footCells.map((v, j) => (
            <td key={p.quarters[j].quarterKey}>{thousands(v)}</td>
          ))}
          {p.showTotal && <td>{thousands(p.footTotal)}</td>}
          <td className="ct-led__total num">{formatMoney(p.footTotal)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

export function PortfolioRead({ model }: PortfolioReadProps) {
  const { quarters } = model;
  // ONE QUARTER NEEDS NO TOTAL COLUMN. The quarter IS the total, and a ledger
  // that prints the same figure twice in adjacent columns teaches the reader
  // that its columns are decoration.
  const showTotal = quarters.length > 1;

  return (
    <Band
      headingId="ct-split-h"
      claim={model.splitClaim}
      note={model.splitNote}
      lead={
        model.bannerTitle ? (
          <Banner type="caution" title={model.bannerTitle} detail={model.bannerDetail} />
        ) : null
      }
      figures={
        <div className="card ct-card">
          <Ledger
            caption="The contract, at client estimate"
            shareHeader="Share of the portfolio"
            quarters={quarters}
            showTotal={showTotal}
            rows={[
              {
                label: 'Contracted',
                cells: quarters.map((q) => q.contracted),
                total: model.contracted,
              },
              {
                label: 'Pipeline — net',
                cells: quarters.map((q) => q.pipeline),
                total: model.netPipeline,
                negative: true,
              },
            ]}
            footLabel="Total portfolio"
            footCells={quarters.map((q) => q.total)}
            footTotal={model.portfolio}
            split={{ solid: model.contracted, hatched: model.netPipeline }}
            splitLabels={['contracted', 'unsigned']}
          />
          <p className="ct-cap">{model.quarterCap}</p>

          <Ledger
            className="ct-led--second"
            caption="The same work, at internal cost"
            shareHeader="Share on a Work Order"
            quarters={quarters}
            showTotal={showTotal}
            rows={[
              {
                label: 'On a Work Order',
                cells: quarters.map((q) => q.costContracted),
                total: model.costContracted,
              },
              {
                label: 'On nothing',
                cells: quarters.map((q) => q.costPipeline),
                total: model.costPipeline,
                negative: true,
              },
            ]}
            footLabel="Internal cost"
            footCells={quarters.map((q) => q.costTotal)}
            footTotal={model.costTotal}
            split={{ solid: model.costContracted, hatched: model.costPipeline }}
            splitLabels={['covered', 'uncovered']}
          />
          <p className="ct-cap">{model.costCap}</p>
        </div>
      }
    >
      <div className="ct-strip">
        <QuarterChips quarters={quarters} />
      </div>

      {/* THE LEGEND DRAWS THIS SCREEN'S OWN MARKS. A legend whose swatch is a
          different object from the thing it explains is one meaning drawn
          twice, which is the seam the deck hit and resolved on the page. */}
      <div className="ct-leg">
        <span className="ct-leg__i">
          <i className="ct-leg__b" /> on a Work Order
        </span>
        <span className="ct-leg__i">
          <i className="ct-leg__b ct-leg__b--pipe" /> priced, unsigned
        </span>
        <span className="ct-leg__i ct-leg__note">
          The hatch takes no colour at all. Red ink beside a hatched bar is the judgement; the hatch
          is only the category.
        </span>
      </div>
    </Band>
  );
}

export default PortfolioRead;
