import { memo, useMemo } from "react";
import { wallPath } from "../game/cells.js";
import "./Board.css";

/** Миниатюра схемы поля: клетки, стены и начальные фигуры, без координат и анимаций. */
function MapThumb({ layout, className = "" }) {
  const n = layout.size;
  const { dark, walls } = useMemo(() => {
    let dark = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if ((r + c) % 2) dark += `M${c} ${r}h1v1h-1z`;
    return { dark, walls: wallPath(layout.walls) };
  }, [layout, n]);
  // Толщина линий растёт с размером поля, чтобы на маленькой картинке стены были видны.
  const stroke = Math.max(0.16, n / 70);

  return (
    <svg className={`map-thumb ${className}`} viewBox={`-0.2 -0.2 ${n + 0.4} ${n + 0.4}`} aria-label={`Схема поля ${n}×${n}`}>
      <path className="cell--dark" d={dark} />
      <path className="wall" d={walls} strokeWidth={stroke} />
      <rect className="border" x={0} y={0} width={n} height={n} strokeWidth={stroke} />
      {layout.pieces.map(({ cell: [r, c], color, kind }) =>
        kind === "cross" ? (
          <path
            key={`${r},${c}`}
            className={`piece--cross piece--${color}`}
            d={`M${c + 0.2} ${r + 0.2}L${c + 0.8} ${r + 0.8}M${c + 0.8} ${r + 0.2}L${c + 0.2} ${r + 0.8}`}
            strokeWidth={stroke}
          />
        ) : (
          <rect key={`${r},${c}`} className={`piece--square piece--${color}`} x={c + 0.15} y={r + 0.15} width={0.7} height={0.7} />
        ),
      )}
    </svg>
  );
}

export default memo(MapThumb);
