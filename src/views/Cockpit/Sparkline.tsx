// The Trend column: one row's gap across the quarter, as a shape.
//
// THE GREY STRIP IS THE TOLERANCE BAND, and that is the whole reason this
// column exists. "This row left the band" has to be readable without telling
// red from teal — deuteranopia makes that pair the hardest there is — so the
// band is drawn as a strip and the line either stays inside it or does not.
// Position against a strip is a shape; it survives greyscale, it survives
// every colour deficiency, and it survives a bad projector.
//
// SHARED Y-DOMAIN ACROSS EVERY ROW, passed in rather than computed per row:
// nine sparklines each scaled to their own extremes are nine pictures that
// cannot be compared, which is the one thing a column of them is for.
//
// aria-hidden, and that is honest here rather than a shortcut: every point on
// this line is also printed as a figure in the same row, three columns to the
// left. A second reading of the same three numbers is noise.
//
// THE END MARKER IS A ZERO-LENGTH ROUND-CAPPED LINE, NOT A <circle>. The
// viewBox is stretched horizontally by preserveAspectRatio="none" so the
// column can grow on an ultrawide, and a circle comes out of that as an
// ellipse — visible as a dash at 1920. A non-scaling stroke is immune.

export interface SparklineProps {
  /** One gap per month, in month order. */
  points: number[];
  /** Shared y-domain, from the model so every row uses the same one. */
  top: number;
  bottom: number;
  tone: 'deficit' | 'surplus' | 'neutral';
  /** The tolerance band, in the same units as the points. */
  tolerance?: number;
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

  const bandTop = y(Math.min(top, tolerance));
  const bandBottom = y(Math.max(bottom, -tolerance));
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
      <rect
        className="spark__band"
        x="0"
        y={bandTop}
        width={W}
        height={Math.max(1, bandBottom - bandTop)}
      />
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
