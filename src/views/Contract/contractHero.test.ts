// The banner's two bars, which make one claim by LENGTH: the portfolio split into
// contracted and pipeline, and the internal cost of the same work against it, on
// one scale. A bar chart is the one place on this page where a wrong number is
// invisible, because nobody reads a width as a figure — so the widths are pinned
// as arithmetic here instead.

import { describe, expect, it } from 'vitest';
import { heroBars, sharePct } from './contractHero';
import type { ContractModel } from './contractModel';

/** Only the four figures the bars read; the rest of the model is not theirs. */
const model = (
  over: Pick<ContractModel, 'contracted' | 'netPipeline' | 'costTotal'>,
): ContractModel =>
  ({ ...over, portfolio: over.contracted + over.netPipeline }) as unknown as ContractModel;

describe('heroBars', () => {
  it('draws contracted and pipeline so that together they are the portfolio', () => {
    const b = heroBars(model({ contracted: 600, netPipeline: 400, costTotal: 500 }));
    expect(b.scale).toBe(1000);
    expect(b.contractedPct).toBe(60);
    expect(b.pipelinePct).toBe(40);
    // THE BANNER'S CLAIM: the two segments are the whole portfolio bar.
    expect(b.contractedPct + b.pipelinePct).toBe(100);
    expect(b.contractedShare).toBe(60);
    expect(b.pipelineShare).toBe(40);
  });

  it('draws the cost bar on the same scale, so its width is cost over portfolio', () => {
    const b = heroBars(model({ contracted: 600, netPipeline: 400, costTotal: 500 }));
    expect(b.costPct).toBe(50);
    expect(b.costOfPortfolio).toBe(50);
    // The same length that the label quotes: one claim, said once in each channel.
    expect(b.costPct).toBe(b.costOfPortfolio);
  });

  it('scales both bars to the larger when cost exceeds the portfolio', () => {
    const b = heroBars(model({ contracted: 300, netPipeline: 200, costTotal: 1000 }));
    // The scale is the cost, the cost bar fills the track, and the portfolio bar
    // is the shorter one — "the work costs twice what it sells for" shown, not
    // clamped away.
    expect(b.scale).toBe(1000);
    expect(b.costPct).toBe(100);
    expect(b.contractedPct).toBe(30);
    expect(b.pipelinePct).toBe(20);
    expect(b.costOfPortfolio).toBe(200);
  });

  it('is empty, not NaN, when nothing is priced — the seed', () => {
    // Every clientEstimate is null on the demo seed: portfolio €0, cost not.
    const b = heroBars(model({ contracted: 0, netPipeline: 0, costTotal: 618480 }));
    expect(b.scale).toBe(618480);
    expect(b.contractedPct).toBe(0);
    expect(b.pipelinePct).toBe(0);
    expect(b.costPct).toBe(100);
    // No portfolio to be a percentage of: null, which the label renders as words.
    expect(b.costOfPortfolio).toBeNull();
    expect(b.contractedShare).toBeNull();
    expect(b.pipelineShare).toBeNull();
  });

  it('draws nothing at all when there is neither a portfolio nor a cost', () => {
    const b = heroBars(model({ contracted: 0, netPipeline: 0, costTotal: 0 }));
    expect(b).toMatchObject({ scale: 0, contractedPct: 0, pipelinePct: 0, costPct: 0 });
  });

  it('does not draw a segment backwards when descoped scope exceeds the pipeline', () => {
    const b = heroBars(model({ contracted: 500, netPipeline: -100, costTotal: 200 }));
    expect(b.pipelinePct).toBe(0);
    expect(b.contractedPct).toBe(100);
  });
});

describe('sharePct', () => {
  it('clamps to 0..100 and is 0 over a zero whole', () => {
    expect(sharePct(5, 0)).toBe(0);
    expect(sharePct(-5, 10)).toBe(0);
    expect(sharePct(15, 10)).toBe(100);
    expect(sharePct(1, 4)).toBe(25);
  });
});
