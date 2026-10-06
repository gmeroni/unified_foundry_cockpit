// The band's right column: every distinct rate the card can charge, ascending.
//
// A BAND WITH A CLAIM AND NO FIGURES IS HALF A BAND. `.band__cols` is a
// two-column grid from 1100 and the claim column is capped at 400, so a Band
// passed no `figures` renders a 400px paragraph beside 1000px of nothing. The
// slot wants a table, and this screen has exactly one thing worth tabulating
// above the fold.
//
// SIX FIELDS DO NOT SHOW A LADDER. The rate card panel below is six inputs in
// two eras, which is the right shape for EDITING and tells a reader nothing
// about the order the rates end up in — and the order is the thing a rate card
// is for. Read off this seed, the ladder says something no field does: the
// post-cutoff flex SIMPLE rate sits below the baseline rate, so a simple skill
// past the pool bills less than the same skill inside it. That is not an error
// and nothing warns about it; it is a fact about the card, and a reader of a
// settings page should be able to see it without doing the sort themselves.
//
// `rateCard()` IN domain/rates.ts IS THE SOURCE, not a second walk over the
// six fields. It is what the estimates screen offers as a row override, so the
// two cannot drift into showing different ladders — and it already handles the
// case this would get wrong by hand: a legacy rate equal to its post-cutoff
// twin is ONE rung with no era, not two that price alike.

import type { DataModel } from './dataModel';

export function RateLadder({ model }: { model: DataModel }) {
  if (model.ladder.length === 0) return null;

  return (
    <div className="card dladder">
      <table className="dtab dtab--rl num">
        <caption className="dladder__c">
          Every rate this card can charge, lowest first
        </caption>
        <thead>
          <tr>
            <th scope="col">Rate</th>
            <th scope="col" className="dtab__mid">
              Tier
            </th>
            <th scope="col" className="dtab__mid">
              Charged for
            </th>
          </tr>
        </thead>
        <tbody>
          {model.ladder.map((rung) => (
            <tr key={`${rung.tier}-${rung.rate}`}>
              <th scope="row" className="dladder__a">
                {rung.amount}
              </th>
              <td className="dtab__mid">
                {rung.tier}
                {rung.legacy ? <span className="dladder__l">legacy</span> : null}
              </td>
              <td className="dtab__mid dladder__w">{rung.when}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="dladder__f">
        {model.flexValue === 0
          ? `Only the baseline rung is being charged today: no quarter has crossed the ${model.thresholdMD} man-day pool, so the four flex rungs are what the card WOULD do rather than what it is doing.`
          : `All of it is live: ${model.ladder.length} rungs, and the flex ones are being charged this horizon.`}
      </p>
    </div>
  );
}

export default RateLadder;
