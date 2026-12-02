import { eloTrendCoords } from "@padelaso/domain/elo-display";
import { cn } from "@/lib/utils";

/**
 * Rating line from `points`. Decorative: the caller shows the same trend as
 * text (EloTrend.summary), so the chart is hidden from screen readers.
 */
export function EloTrendLine({
  points,
  className,
  height = 48,
}: {
  points: readonly number[];
  className?: string;
  height?: number;
}) {
  if (points.length < 2) return null;
  const width = 100;
  const coords = eloTrendCoords(points, width, height);
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cn("w-full overflow-visible text-primary", className)}
      style={{ height }}
    >
      <polyline
        points={coords.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
