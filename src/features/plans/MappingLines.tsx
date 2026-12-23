'use client';

// The Mapping view's lines: one SVG over the map, drawn from the geometry the
// view measured (mappingGeometry.ts). It takes no events (`pointer-events:
// none`); the rows and nodes under it do.
//
// ONE CURVE PER TAG, node to row, and they cannot cross: a tag has one target
// and sits inside its target's band. The four kinds differ by stroke pattern as
// well as colour (the legend draws the same four):
//   name    solid, light      prefix  dashed, with the word "prefix" on it
//   rule    solid, accent     stale   dotted, amber, with the word "check" on it
// Hovering or focusing a node or a row lights that pair and dims the rest.
//
// TWO PREVIEWS ride on top: the pending rule (dashed accent, from the row to the
// node the confirm bar is open for, while the real line is hidden) and a drag in
// progress (solid accent, from the row to the node under the pointer, else to
// the pointer itself).

import { curve, type MapGeometry, type Pt } from './mappingGeometry';
import type { ReactNode } from 'react';
import { isRelated, type Hot, type MapTag, type TagKind } from './mappingModel';

export interface LinesProps {
  geo: MapGeometry | null;
  byKey: Map<string, MapTag>;
  hot: Hot;
  /** The row and node the confirm bar is open for. */
  pending: { key: string; node: string } | null;
  /** A drag in progress: the row, the node under the pointer, the pointer in map coordinates. */
  drag: { key: string; over: string | null; px: number; py: number } | null;
}

const KIND: Record<TagKind, string> = {
  name: 'name',
  prefix: 'prefix',
  rule: 'rule',
  stale: 'stale',
  open: 'name',
  ride: 'name',
};

export function MapLines({ geo, byKey, hot, pending, drag }: LinesProps) {
  if (geo === null) return null;
  const marks: ReactNode[] = [];
  for (const [key, b] of Object.entries(geo.tags)) {
    const tag = byKey.get(key);
    const a = tag?.node ? geo.nodes[tag.node] : undefined;
    if (!tag || !a) continue;
    const kind = KIND[tag.kind];
    const dim = hot !== null && !isRelated(hot, tag);
    const hotLine = hot !== null && !dim;
    const gone = pending?.key === key;
    const cls = `${dim ? ' is-dim' : ''}${hotLine ? ' is-hot' : ''}${gone ? ' is-gone' : ''}`;
    marks.push(
      <g key={key} className={`mp-lg${cls}`}>
        <path className={`mp-ln mp-ln--${kind}`} d={curve(a, b)} />
        <circle className={`mp-pt mp-pt--${kind}`} cx={a.x} cy={a.y} r={3.5} />
        <circle className={`mp-pt mp-pt--${kind}`} cx={b.x} cy={b.y} r={3.5} />
        {kind === 'prefix' || kind === 'stale' ? (
          <text
            className={`mp-ltxt${kind === 'stale' ? ' mp-ltxt--stale' : ''}`}
            x={(a.x + b.x) / 2}
            y={(a.y + b.y) / 2 + 4}
          >
            {kind === 'stale' ? 'check' : 'prefix'}
          </text>
        ) : null}
      </g>,
    );
  }

  const preview = (src: Pt | undefined, dst: Pt | undefined, kind: 'pend' | 'drag') =>
    src && dst ? (
      <g key={kind} className="mp-lg">
        <path className={`mp-ln mp-ln--${kind}`} d={curve(dst, src)} />
        <circle className={`mp-pt mp-pt--${kind}`} cx={src.x} cy={src.y} r={4} />
        <circle className={`mp-pt mp-pt--${kind}`} cx={dst.x} cy={dst.y} r={4} />
      </g>
    ) : null;

  if (pending) marks.push(preview(geo.tags[pending.key], geo.nodes[pending.node], 'pend'));
  if (drag) {
    const over = drag.over ? geo.nodes[drag.over] : undefined;
    marks.push(preview(geo.tags[drag.key], over ?? { x: drag.px, y: drag.py }, 'drag'));
  }

  return (
    <svg className="mp-lines" width={geo.w} height={geo.h} aria-hidden="true" focusable="false">
      {marks}
    </svg>
  );
}
