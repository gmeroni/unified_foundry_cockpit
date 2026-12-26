// The history graph's drawing: one `aria-hidden` SVG, as wide as its lanes need and as
// tall as the list, laid above the rows' backgrounds (it ignores the pointer). Rows have fixed heights (`ITEM_HEIGHT`), so the graph
// reads its y positions from the model and never measures the DOM. Edges first, then
// nodes. A fork is a vertical run that turns into its parent's lane with an 8 px
// quarter arc, never a diagonal. Every colour is a token; the rows carry the same
// facts in text.

import type { HistoryGraph as Graph } from './historyGraph';
import { ITEM_HEIGHT, LANE_PITCH, LANE_X0, gutterFor, itemCentres } from './historyGraph';

const ARC = 8;

const laneX = (lane: number): number => LANE_X0 + lane * LANE_PITCH;

export function GraphSvg({ graph, pickedId }: { graph: Graph; pickedId: string | null }) {
  const { items, edges } = graph;
  const centres = itemCentres(items);
  const height = items.reduce((h, i) => h + ITEM_HEIGHT[i.kind], 0);
  const gutter = gutterFor(graph.laneCount);
  const yOf = new Map(items.map((it, i) => [it.key, centres[i]!]));

  return (
    <svg
      className="tl-tmp__graph"
      width={gutter}
      height={height}
      viewBox={`0 0 ${gutter} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      {edges.map((e) => {
        const y1 = yOf.get(e.from);
        if (y1 === undefined) return null;
        const below = e.to === 'below';
        const y2 = below ? height : yOf.get(e.to);
        if (y2 === undefined) return null;
        const x1 = laneX(e.fromLane);
        const x2 = laneX(e.toLane);
        const dotted = below && !e.dropped ? ' tl-tmp__edge--below' : '';
        const key = `${e.from}>${e.to}`;
        const cls = e.dropped ? 'tl-tmp__edge tl-tmp__edge--dropped' : 'tl-tmp__edge';
        if (x1 === x2) {
          return <path key={key} className={cls + dotted} d={`M${x1} ${y1}V${y2}`} />;
        }
        const dir = x2 < x1 ? -1 : 1;
        const sweep = dir < 0 ? 1 : 0;
        const arcEnd = Math.min(y2, Math.max(y1, y2 - ARC));
        const fork = `M${x1} ${arcEnd}a${ARC} ${ARC} 0 0 ${sweep} ${dir * ARC} ${y2 - arcEnd}H${x2}`;
        // A branch is a solid run on its own lane; only the fork into the parent's lane is dashed.
        return (
          <g key={key}>
            {arcEnd > y1 ? <path className={cls} d={`M${x1} ${y1}V${arcEnd}`} /> : null}
            <path className={cls + (e.dropped ? ' tl-tmp__edge--fork' : dotted)} d={fork} />
          </g>
        );
      })}
      {items.map((it, i) => {
        const cy = centres[i]!;
        if (it.kind === 'now') {
          return (
            <circle
              key={it.key}
              className="tl-tmp__node tl-tmp__node--now"
              cx={laneX(0)}
              cy={cy}
              r={6}
            />
          );
        }
        if (it.kind === 'restore') {
          return (
            <g key={it.key} className="tl-tmp__node tl-tmp__node--restore">
              <circle cx={laneX(0)} cy={cy} r={8} />
              <path
                className="tl-tmp__restore-glyph"
                transform={`translate(${laneX(0) - 5} ${cy - 5})`}
                d="M1.5 5a3.5 3.5 0 1 0 1-2.5M1.5 1v2.2h2.2"
              />
            </g>
          );
        }
        if (it.kind !== 'version') return null;
        const x = laneX(it.lane);
        const picked = it.key === pickedId;
        return (
          <g key={it.key}>
            {picked ? <circle className="tl-tmp__halo" cx={x} cy={cy} r={9} /> : null}
            <circle
              className={
                picked
                  ? 'tl-tmp__node tl-tmp__node--picked'
                  : it.dropped
                    ? 'tl-tmp__node tl-tmp__node--dropped'
                    : 'tl-tmp__node tl-tmp__node--version'
              }
              cx={x}
              cy={cy}
              r={picked ? 6 : 5}
            />
            {it.branchEnd ? (
              <path className="tl-tmp__cap" d={`M${x - 8} ${cy - 10}H${x + 8}`} />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}
