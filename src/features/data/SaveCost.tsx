// What a save here costs: the one statement on this screen that is about
// consequence rather than configuration, as a strip above the six panels.
//
// IT WAS HALF OF A RAIL, and the other half was a table of contents. When every
// panel folded to one line (Panel.tsx), the closed panels became the table of
// contents — six names in order, each with its summary — so the rail repeated
// them beside themselves and held 424px of a 1400px page to do it. The table of
// contents went; this card stayed, and moved to where it is read: above the
// first panel, before anybody opens one. A link to a panel still opens it
// (panelState.tsx), from the hero, the address bar or another page.
//
// THE SAME TWO REGIONS AS THE BAND AND THE PANELS. From 1400 the claim and its
// sentence sit in the left column and the property list starts on the band's
// figures edge, so the band's table, these figures and every open panel's
// controls share one vertical line. data.css has the arithmetic.

import type { DataModel } from './dataModel';

export function SaveCost({ model }: { model: DataModel }) {
  return (
    <section className="dcost" aria-labelledby="dcost-h">
      <div className="dcost__c">
        <h2 className="dcost__h" id="dcost-h">
          What a save here costs
        </h2>
        <p className="dcost__p">{model.costNote}</p>
      </div>
      <dl className="dpl">
        <Row k="Projects priced from this card" v={model.projectCount} />
        <Row k="People on the roster" v={model.peopleTotal} />
        <Row k="Months with an override" v={`${model.overriddenCount} of ${model.monthCount}`} />
        <Row k="Profiles that cannot be removed" v={model.lockedSkillCount} />
        <Row k="Rates the card can charge" v={model.rateCount} />
        {model.nameConformance ? (
          <Row
            k="Live projects on a standard name"
            v={`${model.nameConformance.standard} of ${model.nameConformance.live}`}
          />
        ) : null}
        {model.issues.length > 0 ? (
          <Row k="Rates priced the wrong way round" v={model.issues.length} neg />
        ) : null}
      </dl>
    </section>
  );
}

function Row({ k, v, neg }: { k: string; v: string | number; neg?: boolean }) {
  return (
    <div className="dpl__r">
      <dt className="dpl__k">{k}</dt>
      {/* NOT COLOURED BY DEFAULT, and the restraint is the mockup's own
          finding one panel over: a column of semantic ink down a settings
          card makes the one figure that is actually a decision indistinct
          from four that are merely counts. */}
      <dd className={`dpl__v num${neg ? ' dpl__v--neg' : ''}`}>{v}</dd>
    </div>
  );
}

export default SaveCost;
