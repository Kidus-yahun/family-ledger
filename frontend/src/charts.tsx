interface ChartPoint {
  label: string;
  deposited: number;
  confirmed: number;
}

function niceMax(value: number): number {
  if (value <= 0) return 100;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
}

function compact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1)}k`;
  return String(Math.round(value));
}

export function BarChart({ data, height = 240 }: { data: ChartPoint[]; height?: number }) {
  const width = 680;
  const margin = { top: 18, right: 10, bottom: 30, left: 46 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;
  const max = niceMax(Math.max(...data.map((d) => Math.max(d.deposited, d.confirmed)), 0));
  const slot = plotW / Math.max(data.length, 1);
  const barW = Math.min(slot * 0.26, 18);
  const gap = 4;

  const y = (value: number) => margin.top + plotH - (value / max) * plotH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => max * fraction);

  return (
    <svg
      className="bar-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Monthly deposits chart"
    >
      {ticks.map((tick) => (
        <g key={tick}>
          <line
            x1={margin.left}
            x2={width - margin.right}
            y1={y(tick)}
            y2={y(tick)}
            className="chart-grid"
          />
          <text x={margin.left - 8} y={y(tick) + 4} className="chart-axis" textAnchor="end">
            {compact(tick)}
          </text>
        </g>
      ))}

      {data.map((point, index) => {
        const cx = margin.left + slot * index + slot / 2;
        const isLast = index === data.length - 1;
        return (
          <g key={`${point.label}-${index}`} className="chart-group">
            <title>
              {point.label}: deposited {point.deposited.toLocaleString()} ETB, confirmed{" "}
              {point.confirmed.toLocaleString()} ETB
            </title>
            <rect
              x={cx - barW - gap / 2}
              y={y(point.deposited)}
              width={barW}
              height={Math.max(margin.top + plotH - y(point.deposited), 1)}
              rx={barW / 2.6}
              className={`chart-bar ${isLast ? "chart-bar-current" : ""}`}
            />
            <rect
              x={cx + gap / 2}
              y={y(point.confirmed)}
              width={barW}
              height={Math.max(margin.top + plotH - y(point.confirmed), 1)}
              rx={barW / 2.6}
              className="chart-bar chart-bar-confirmed"
            />
            <text x={cx} y={height - 8} className="chart-axis" textAnchor="middle">
              {point.label}
            </text>
          </g>
        );
      })}
      <line
        x1={margin.left}
        x2={width - margin.right}
        y1={margin.top + plotH}
        y2={margin.top + plotH}
        className="chart-baseline"
      />
    </svg>
  );
}
