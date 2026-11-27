import { formatDate } from "../game/format.js";

const W = 640;
const H = 220;
const PAD = { left: 44, right: 14, top: 14, bottom: 24 };

/** «Круглые» значения для подписей оси рейтинга. */
function ticks(min, max) {
  const span = max - min;
  const step = [10, 20, 25, 50, 100, 200, 250, 500].find((s) => span / s <= 5) ?? 1000;
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(v);
  return out;
}

/**
 * График изменения рейтинга по партиям (простой SVG без библиотек).
 * points — rating_history: [{game_id, at, rating}], первая точка — начальный рейтинг 1500.
 * По горизонтали — номер партии: так график читается ровно и при перерывах в игре.
 */
export default function RatingChart({ points }) {
  if (!points || points.length < 2) return <p className="muted chart-empty">График появится после первой партии.</p>;

  const values = points.map((p) => p.rating);
  let min = Math.min(...values);
  let max = Math.max(...values);
  const margin = Math.max(10, (max - min) * 0.1);
  min -= margin;
  max += margin;

  const x = (i) => PAD.left + (i / (points.length - 1)) * (W - PAD.left - PAD.right);
  const y = (v) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.rating).toFixed(1)}`).join("");
  const area = `${line}L${x(points.length - 1)} ${H - PAD.bottom}L${x(0)} ${H - PAD.bottom}Z`;
  const showDots = points.length <= 60;

  return (
    <svg className="rating-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="График изменения рейтинга">
      {ticks(min, max).map((v) => (
        <g key={v}>
          <line className="rating-chart__grid" x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
          <text className="rating-chart__label" x={PAD.left - 8} y={y(v)}>
            {v}
          </text>
        </g>
      ))}
      <text className="rating-chart__label rating-chart__label--x" x={PAD.left} y={H - 6}>
        начало
      </text>
      <text className="rating-chart__label rating-chart__label--x rating-chart__label--end" x={W - PAD.right} y={H - 6}>
        партий: {points.length - 1}
      </text>
      <path className="rating-chart__area" d={area} />
      <path className="rating-chart__line" d={line} />
      {showDots &&
        points.map((p, i) => (
          <circle key={i} className="rating-chart__dot" cx={x(i)} cy={y(p.rating)} r={3}>
            <title>{`${p.rating}${p.at ? " · " + formatDate(p.at) : ""}`}</title>
          </circle>
        ))}
    </svg>
  );
}
