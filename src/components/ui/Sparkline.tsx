// Sparkline — a short series as a shape, with its tolerance band drawn behind
// it. Extracted from features/team/gap/Sparkline.tsx; the reasoning is that
// component's, carried rather than summarised.
//
// THE GREY STRIP IS THE TOLERANCE BAND, and that is the whole reason a trend
// column exists at all. "This row left the band" has to be readable without
// telling red from teal — deuteranopia makes that pair the hardest there is —
// so the band is drawn as a strip and the line either stays inside it or does
// not. Position against a strip is a shape; it survives greyscale, it survives
// every colour deficiency, and it survives a bad projector. It is a redundant
// channel, not decoration, and removing it removes a claim.
//
// SHARED Y-DOMAIN ACROSS EVERY ROW, passed in rather than computed per row:
// nine sparklines each scaled to their own extremes are nine pictures that
// cannot be compared, which is the one thing a column of them is for. The
// caller owns the domain because only the caller can see the whole column.
//
// aria-hidden, and that is honest here rather than a shortcut — but only
// UNDER A CONDITION THE CALLER OWNS: every point on this line must also be
// printed as a figure in the same row. Where that holds, a second reading of
// the same three numbers is noise. Where it does not, the shape is the only
// statement of a fact and the row needs words of its own beside it; the
// Cockpit's heatmap writes a sentence into the cell for exactly that reason.
//
// THE END MARKER IS A ZERO-LENGTH ROUND-CAPPED LINE, NOT A <circle>. The
// viewBox is stretched horizontally by preserveAspectRatio="none" so the
// column can grow on an ultrawide, and a circle comes out of that as an
// ellipse — visible as a dash at 1920. A non-scaling stroke is immune.
//
// SIZE IS CSS, NOT A PROP. `.spark` reads --spark-w and --spark-h (page.css),
// so a view with a wider trend column sets them on the cell. The viewBox is
// fixed and the stroke is non-scaling, so nothing here has to know.

export interface SparklineProps {
  /** The series, in order. Two or more points; one renders a single dot. */
  points: number[];
  /** Shared y-domain, from the caller's model so every row uses the same one. */
  top: number;
  bottom: number;
  /** Which ink the line takes. 'neutral' is the muted body ink. */
  tone: 'deficit' | 'surplus' | 'neutral';
  /**
   * Half-width of the tolerance strip, in the same units as the points.
   *
   * PASS null WHERE THERE IS NO TOLERANCE TO DRAW. A series of money over
   * quarters has no band — it has a trend and nothing to be inside or outside
   * of — and the default would otherwise draw a ±0.5 strip around zero that
   * means nothing, on a scale where 0.5 is half a euro. Defaults to 0.5
   * because that is the FTE tolerance every gap series in this app uses.
   */
  tolerance?: number | null;
}

const W = 72;
const H = 26;
const PAD_X = 6;
const PAD_Y = 3;

export function Sparkline({ points, top, bottom, tone, tolerance = 0.5 }: SparklineProps) {
  if (points.length === 0) return null;

  const span = top - bottom || 1;
  const y = (value: number) => PAD_Y + ((top - value) / span) * (H - 2 * PAD_Y);
  const x = (i: number) =>
    points.length === 1 ? W / 2 : PAD_X + (i * (W - 2 * PAD_X)) / (points.length - 1);

  const band =
    tolerance == null || tolerance <= 0
      ? null
      : { top: y(Math.min(top, tolerance)), bottom: y(Math.max(bottom, -tolerance)) };
  const zero = y(0);
  const line = points.map((p, i) => `${x(i)},${y(p)}`).join(' ');
  const lastX = x(points.length - 1);
  const lastY = y(points[points.length - 1]);
  const mod = tone === 'neutral' ? '' : ` spark__l--${tone}`;

  return (
    <svg
      className="spark"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {band ? (
        <rect
          className="spark__band"
          x="0"
          y={band.top}
          width={W}
          height={Math.max(1, band.bottom - band.top)}
        />
      ) : null}
      <line className="spark__zero" x1="0" y1={zero} x2={W} y2={zero} />
      <polyline className={`spark__l${mod}`} points={line} />
      <line
        className={`spark__d${tone === 'neutral' ? '' : ` spark__d--${tone}`}`}
        x1={lastX}
        y1={lastY}
        x2={lastX + 0.01}
        y2={lastY}
      />
    </svg>
  );
}

export default Sparkline;
