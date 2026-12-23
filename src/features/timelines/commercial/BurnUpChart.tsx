'use client';

// The board's burn-up: actual cumulative man-days against the DevOps backlog and
// the quote, with today, the plan end and the forecast finish marked.
//
// COPIED FROM src/features/plans/BurnUpChart.tsx (a view cannot import a view) with
// the same encoding: actual solid heavy and stepped (a story closes in a lump)
// with a filled end dot, planned muted and dotted, Backlog and Quoted as labelled
// hairline rules, Today and Plan end as vertical rules labelled in the top
// margin. ADDED (design deviation #9): a dashed "Forecast finish" vertical rule
// in body ink. STILL NO FORECAST LINE: the house burn-up dropped it on purpose.
//
// DRAWN AT ITS OWN PIXEL WIDTH (the viewBox is the measured width), so 12px
// labels stay 12px in a 592px panel. Before the first measurement, and in jsdom,
// it draws at 592. ACCESSIBLE as an image with a summary sentence plus the weekly
// points as a visually hidden table.

import { useEffect, useRef, useState } from 'react';
import { formatDate } from '@/features/timelines/engine';
import type { DateFormat } from '@/features/timelines/engine';
import { formatMD } from '@/lib/format';
import { burnSeries, chartSummary, monthTicks, niceTicks } from './commercialModel';
import type { Burn, XY } from './commercialModel';

const DEFAULT_W = 592;
const M = { l: 44, r: 40, t: 24, b: 26 };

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

const isoOf = (day: number): string => new Date(day * 86_400_000).toISOString().slice(0, 10);

export function BurnUpChart({
  burn,
  today,
  format,
}: {
  burn: Burn;
  today: string;
  format: DateFormat;
}) {
  const [ref, width] = useWidth();
  const s = burnSeries(burn, today);

  if (s.empty) {
    return (
      <p className="tl-burn__empty">
        Nothing to chart yet: no DevOps story is sized against this board. Give its stories an
        Effort and the burn-up draws here.
      </p>
    );
  }

  const W = width;
  const H = Math.round(Math.min(280, Math.max(220, W * 0.47)));
  const pw = W - M.l - M.r;
  const ph = H - M.t - M.b;
  const yTicks = niceTicks(s.y1 * 1.05);
  const yMax = Math.max(yTicks[yTicks.length - 1], s.y1);
  const span = Math.max(1, s.x1 - s.x0);
  const X = (d: number) => M.l + ((d - s.x0) / span) * pw;
  const Y = (v: number) => M.t + ph - (v / yMax) * ph;
  const pts = (a: XY[]) => a.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ');

  const months = monthTicks(s.x0, s.x1);
  const yBacklog = Y(s.backlog);
  const yQuoted = s.quoted === null ? null : Y(s.quoted);
  const quotedAbove = yQuoted === null ? false : yQuoted <= yBacklog;
  const todayX = X(s.today);
  const endX = s.planEnd === null ? null : X(s.planEnd);
  const foreX = s.forecast === null ? null : X(s.forecast);
  const pEnd = s.planned[s.planned.length - 1];
  const hasPlan = s.planned.length > 0;
  // Labels sit left of a rule when there is room to the right, else right of it.
  const side = (x: number): { dx: number; anchor: 'start' | 'end' } =>
    x > W - M.r - 90 ? { dx: -5, anchor: 'end' } : { dx: 5, anchor: 'start' };

  return (
    <figure className="tl-burn">
      <div ref={ref} className="tl-burn__box">
        <svg
          className="tl-burn__svg"
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          role="img"
          aria-label={chartSummary(burn, format)}
        >
          {yTicks.map((v) => (
            <g key={v}>
              <line className="tl-bu-grid" x1={M.l} x2={W - M.r} y1={Y(v)} y2={Y(v)} />
              <text className="tl-bu-tick" x={M.l - 6} y={Y(v) + 4} textAnchor="end">
                {v}
              </text>
            </g>
          ))}
          <text className="tl-bu-tick" x={M.l - 6} y={M.t - 10} textAnchor="end">
            MD
          </text>
          {months.map((t) => (
            <g key={t.x}>
              <line
                className="tl-bu-axis"
                x1={X(t.x)}
                x2={X(t.x)}
                y1={M.t + ph}
                y2={M.t + ph + 4}
              />
              <text className="tl-bu-tick" x={X(t.x)} y={H - 8} textAnchor="middle">
                {t.label}
              </text>
            </g>
          ))}
          <line className="tl-bu-axis" x1={M.l} x2={W - M.r} y1={M.t + ph} y2={M.t + ph} />

          <line
            className="tl-bu-rule tl-bu-rule--backlog"
            x1={M.l}
            x2={W - M.r}
            y1={yBacklog}
            y2={yBacklog}
          />
          <text className="tl-bu-lbl" x={M.l + 4} y={quotedAbove ? yBacklog + 13 : yBacklog - 5}>
            Backlog {formatMD(s.backlog)}
          </text>
          {yQuoted !== null && s.quoted !== null ? (
            <>
              <line
                className="tl-bu-rule tl-bu-rule--quoted"
                x1={M.l}
                x2={W - M.r}
                y1={yQuoted}
                y2={yQuoted}
              />
              <text className="tl-bu-lbl" x={M.l + 4} y={quotedAbove ? yQuoted - 5 : yQuoted + 13}>
                Quoted {formatMD(s.quoted)}
              </text>
            </>
          ) : null}

          <line
            className="tl-bu-vrule tl-bu-vrule--today"
            x1={todayX}
            x2={todayX}
            y1={M.t - 4}
            y2={M.t + ph}
          />
          <text
            className="tl-bu-lbl tl-bu-lbl--strong"
            x={todayX + side(todayX).dx}
            y={M.t - 8}
            textAnchor={side(todayX).anchor}
          >
            Today
          </text>
          {endX !== null && s.planEnd !== null ? (
            <>
              <line
                className="tl-bu-vrule tl-bu-vrule--end"
                x1={endX}
                x2={endX}
                y1={M.t - 4}
                y2={M.t + ph}
              />
              <text className="tl-bu-lbl" x={endX - 5} y={M.t - 8} textAnchor="end">
                Plan end {formatDate(isoOf(s.planEnd), format)}
              </text>
            </>
          ) : null}
          {foreX !== null && s.forecast !== null ? (
            <>
              <line
                className="tl-bu-vrule tl-bu-vrule--forecast"
                x1={foreX}
                x2={foreX}
                y1={M.t - 4}
                y2={M.t + ph}
              />
              <text
                className="tl-bu-lbl tl-bu-lbl--strong"
                x={foreX + 5}
                y={M.t - 8}
                textAnchor="start"
              >
                Forecast finish {formatDate(isoOf(s.forecast), format)}
              </text>
            </>
          ) : null}

          {hasPlan ? (
            <>
              <polyline className="tl-bu-line tl-bu-line--planned" points={pts(s.planned)} />
              <text className="tl-bu-lbl" x={X(pEnd.x) - 6} y={Y(pEnd.y) + 15} textAnchor="end">
                Planned
              </text>
            </>
          ) : null}
          {s.actual.length > 0 && s.actualEnd ? (
            <>
              <polyline className="tl-bu-line tl-bu-line--actual" points={pts(s.actual)} />
              <circle className="tl-bu-dot" cx={X(s.actualEnd.x)} cy={Y(s.actualEnd.y)} r={4} />
              <text
                className="tl-bu-lbl tl-bu-lbl--strong"
                x={X(s.actualEnd.x) + 7}
                y={Y(s.actualEnd.y) + 14}
              >
                Actual
              </text>
            </>
          ) : null}
        </svg>
      </div>

      <table className="tl-sr">
        <caption>Weekly cumulative man-days</caption>
        <thead>
          <tr>
            <th scope="col">Week of</th>
            {hasPlan ? <th scope="col">Planned cumulative MD</th> : null}
            <th scope="col">Actual cumulative MD</th>
          </tr>
        </thead>
        <tbody>
          {s.table.map((r) => (
            <tr key={r.week}>
              <th scope="row">{formatDate(r.week, format)}</th>
              {hasPlan ? <td>{r.planned === null ? '—' : formatMD(r.planned)}</td> : null}
              <td>{r.actual === null ? '—' : formatMD(r.actual)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
