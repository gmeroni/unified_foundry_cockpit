'use client';

// The selected group's burn-up: planned and actual cumulative man-days against
// the DevOps backlog and the quote, with today and the plan's end marked and a
// dashed forecast from the last actual point to the finish.
//
// A DECLARATIVE SVG, drawn from `burnSeries` (burnModel.ts), which holds every
// number. The geometry here is only scales.
//
// DRAWN AT ITS OWN PIXEL WIDTH. The viewBox is the measured width of the box, not
// a fixed 640 scaled down: the rail is 400px and a scaled chart would set its
// 11px labels at 7px. `width: 100%` and the viewBox together still make it
// responsive; before the first measurement (and in jsdom, which has no
// ResizeObserver) it draws at 560.
//
// EVERY LINE HAS A SECOND CHANNEL BESIDE ITS COLOUR, and a direct label instead
// of a legend:
//   Planned   muted ink, dotted         label at its end
//   Actual    body ink, solid and heavy, stepped (a story closes in a lump),
//             filled dot at its last point
//   Forecast  deficit ink when late, neutral when not, dashed, hollow dot at
//             the finish
// Backlog and Quoted are hairline rules labelled in text; the label of the higher
// sits above its rule and the lower below, so two close rules never share a line.
//
// ACCESSIBLE as an image with a summary, plus the weekly points as a visually
// hidden table: the chart's own numbers, readable in order. A group with no
// sized story and no plan gets a sentence, not an empty axis.

import { useEffect, useRef, useState } from 'react';
import { formatDate, formatMD } from '@/lib/format';
import { burnSeries, chartSummary, monthTicks, niceTicks, slipLabel, type XY } from './burnModel';
import type { PlanGroupRow } from './plansModel';

export interface BurnUpChartProps {
  row: PlanGroupRow;
  asOf: string;
}

const DEFAULT_W = 560;
const M = { l: 44, r: 48, t: 22, b: 26 };

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(DEFAULT_W);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const next = Math.round(entry.contentRect.width);
      if (next > 0) setW(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function BurnUpChart({ row, asOf }: BurnUpChartProps) {
  const [ref, width] = useWidth();
  const s = burnSeries(row, asOf);

  if (s.empty) {
    return (
      <p className="pb-chart__empty">
        Nothing to chart yet: this group has no sized DevOps stories to burn. Give its stories an
        Effort and the burn-up draws here.
      </p>
    );
  }

  const W = width;
  const H = Math.round(Math.min(340, Math.max(240, W * 0.62)));
  const pw = W - M.l - M.r;
  const ph = H - M.t - M.b;
  const yTicks = niceTicks(s.y1 * 1.05);
  const yMax = Math.max(yTicks[yTicks.length - 1], s.y1);
  const X = (d: number) => M.l + ((d - s.x0) / (s.x1 - s.x0)) * pw;
  const Y = (v: number) => M.t + ph - (v / yMax) * ph;
  const pts = (a: XY[]) => a.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');

  const months = monthTicks(s.x0, s.x1);
  const yBacklog = Y(s.backlogMD);
  const yQuoted = s.quotedMD === null ? null : Y(s.quotedMD);
  // The higher rule (smaller y) takes its label above, the lower one below.
  const quotedAbove = yQuoted === null ? false : yQuoted <= yBacklog;
  const todayX = X(s.today);
  const pEnd = s.planned[s.planned.length - 1];
  const aEnd = s.actualEnd;
  // Label boxes, roughly: Planned ~50px left of its end, Actual ~44px right of its dot.
  const labelsCollide =
    pEnd !== undefined &&
    aEnd !== undefined &&
    aEnd !== null &&
    Math.abs(Y(pEnd.y) - Y(aEnd.y)) < 18 &&
    X(aEnd.x) + 51 > X(pEnd.x) - 56 &&
    X(aEnd.x) + 7 < X(pEnd.x) - 6;
  const endX = s.planEnd === null ? null : X(s.planEnd);
  const todayLeft = endX === null ? false : endX > todayX; // label side
  const { forecast: fc } = s;
  const slip = slipLabel(row.totals.forecast.slipWeeks);
  const forecastLabel = slip === '—' ? 'Forecast' : `Forecast ${slip}`;

  return (
    <figure className="pb-chart">
      <div ref={ref} className="pb-chart__box">
        <svg
          className="pb-chart__svg"
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          role="img"
          aria-label={chartSummary(row, asOf)}
        >
          {/* y grid and ticks */}
          {yTicks.map((v) => (
            <g key={v}>
              <line className="pb-grid" x1={M.l} x2={W - M.r} y1={Y(v)} y2={Y(v)} />
              <text className="pb-tick" x={M.l - 6} y={Y(v) + 4} textAnchor="end">
                {v}
              </text>
            </g>
          ))}
          <text className="pb-tick" x={M.l - 6} y={M.t - 9} textAnchor="end">
            MD
          </text>

          {/* x month ticks */}
          {months.map((t) => (
            <g key={t.x}>
              <line className="pb-axis" x1={X(t.x)} x2={X(t.x)} y1={M.t + ph} y2={M.t + ph + 4} />
              <text className="pb-tick" x={X(t.x)} y={H - 8} textAnchor="middle">
                {t.label}
              </text>
            </g>
          ))}
          <line className="pb-axis" x1={M.l} x2={W - M.r} y1={M.t + ph} y2={M.t + ph} />

          {/* the two horizontal rules */}
          <line
            className="pb-rule pb-rule--backlog"
            x1={M.l}
            x2={W - M.r}
            y1={yBacklog}
            y2={yBacklog}
          />
          <text
            className="pb-lbl pb-lbl--rule"
            x={M.l + 4}
            y={quotedAbove ? yBacklog + 13 : yBacklog - 5}
          >
            DevOps backlog {formatMD(s.backlogMD)}
          </text>
          {yQuoted !== null && s.quotedMD !== null && (
            <>
              <line
                className="pb-rule pb-rule--quoted"
                x1={M.l}
                x2={W - M.r}
                y1={yQuoted}
                y2={yQuoted}
              />
              <text
                className="pb-lbl pb-lbl--rule"
                x={M.l + 4}
                y={quotedAbove ? yQuoted - 5 : yQuoted + 13}
              >
                Quoted {formatMD(s.quotedMD)}
              </text>
            </>
          )}

          {/* today and plan end. Their labels sit in the top margin, above the
              rules' ends: inside the plot they landed on the backlog rule's
              label whenever today was the chart's left edge. */}
          <line
            className="pb-vrule pb-vrule--today"
            x1={todayX}
            x2={todayX}
            y1={M.t - 4}
            y2={M.t + ph}
          />
          <text
            className="pb-lbl pb-lbl--strong"
            x={todayX + (todayLeft ? -5 : 5)}
            y={M.t - 8}
            textAnchor={todayLeft ? 'end' : 'start'}
          >
            Today
          </text>
          {endX !== null && (
            <>
              <line
                className="pb-vrule pb-vrule--end"
                x1={endX}
                x2={endX}
                y1={M.t - 4}
                y2={M.t + ph}
              />
              <text
                className="pb-lbl"
                x={endX + (todayLeft ? 5 : -5)}
                y={M.t - 8}
                textAnchor={todayLeft ? 'start' : 'end'}
              >
                Plan end
              </text>
            </>
          )}

          {/* series. "Planned" ends left of its last point and "Actual" right
              of its dot; when today is near the plan end at the same height
              the two land on each other, and Planned steps down a line. */}
          {s.planned.length > 0 && (
            <>
              <polyline className="pb-line pb-line--planned" points={pts(s.planned)} />
              <text
                className="pb-lbl pb-lbl--planned"
                x={X(s.planned[s.planned.length - 1].x) - 6}
                y={Y(s.planned[s.planned.length - 1].y) + (labelsCollide ? 30 : 15)}
                textAnchor="end"
              >
                Planned
              </text>
            </>
          )}
          {fc && (
            <>
              <polyline
                className={`pb-line pb-line--forecast${s.late ? ' is-late' : ''}`}
                points={pts(fc)}
              />
              <circle
                className={`pb-dot pb-dot--forecast${s.late ? ' is-late' : ''}`}
                cx={X(fc[1].x)}
                cy={Y(fc[1].y)}
                r={4}
              />
              <text
                className={`pb-lbl pb-lbl--forecast${s.late ? ' is-late' : ''}`}
                x={(X(fc[0].x) + X(fc[1].x)) / 2}
                y={(Y(fc[0].y) + Y(fc[1].y)) / 2 - 8}
                textAnchor="middle"
              >
                {forecastLabel}
              </text>
            </>
          )}
          {s.actual.length > 0 && s.actualEnd && (
            <>
              <polyline className="pb-line pb-line--actual" points={pts(s.actual)} />
              <circle
                className="pb-dot pb-dot--actual"
                cx={X(s.actualEnd.x)}
                cy={Y(s.actualEnd.y)}
                r={4}
              />
              <text
                className="pb-lbl pb-lbl--actual"
                x={X(s.actualEnd.x) + 7}
                y={Y(s.actualEnd.y) + 14}
              >
                Actual
              </text>
            </>
          )}
        </svg>
      </div>

      <table className="pb-sr">
        <caption>Weekly cumulative man-days, {row.label}</caption>
        <thead>
          <tr>
            <th scope="col">Week of</th>
            <th scope="col">Planned cumulative MD</th>
            <th scope="col">Actual cumulative MD</th>
          </tr>
        </thead>
        <tbody>
          {s.table.map((r) => (
            <tr key={r.week}>
              <th scope="row">{formatDate(r.week)}</th>
              <td>{r.planned === null ? '—' : formatMD(r.planned)}</td>
              <td>{r.actual === null ? '—' : formatMD(r.actual)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
