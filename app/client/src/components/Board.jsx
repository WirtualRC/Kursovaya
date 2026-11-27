import { memo, useEffect, useMemo, useRef, useState } from "react";
import { LETTERS, cellKey, wallPath } from "../game/cells.js";
import "./Board.css";

// Если за раз изменилось больше клеток, это новая позиция или прыжок по записи — без анимации.
const MAX_ANIMATED = 6;

/** Крестик из двух отдельных черт: так анимация может писать их по очереди.
 *  pathLength=1 — длина каждой черты для штриховой анимации. */
function Cross({ color, first, second }) {
  return (
    <g className={`piece piece--cross piece--${color}`}>
      <path className="stroke stroke--1" pathLength={1} d={first} />
      <path className="stroke stroke--2" pathLength={1} d={second} />
    </g>
  );
}

/** Фигура в клетке [r, c]: крестик из двух линий или квадрат. */
export function Piece({ color, kind, r, c }) {
  if (kind === "cross") {
    const p = 0.25;
    return (
      <Cross
        color={color}
        first={`M${c + p} ${r + p}L${c + 1 - p} ${r + 1 - p}`}
        second={`M${c + 1 - p} ${r + p}L${c + p} ${r + 1 - p}`}
      />
    );
  }
  const s = 0.15;
  return <rect className={`piece piece--square piece--${color}`} x={c + s} y={r + s} width={1 - 2 * s} height={1 - 2 * s} />;
}

/** Псевдослучайное число 0..1, одинаковое для клетки при каждом рендере. */
function noise(r, c, seed) {
  const x = Math.sin(r * 127.1 + c * 311.7 + seed * 74.7) * 43758.5453;
  return +(x - Math.floor(x)).toFixed(3);
}

/** Клетки поля — не меняются за партию, пересчитываются только при смене карты. */
const Cells = memo(function Cells({ size }) {
  const cells = [];
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++)
      cells.push(
        <rect
          key={cellKey(r, c)}
          className={`cell ${(r + c) % 2 ? "cell--dark" : "cell--light"}`}
          x={c}
          y={r}
          width={1}
          height={1}
          // Постоянные для клетки случайные числа — для «переливания» клеток в CSS.
          style={{ "--rnd1": noise(r, c, 1), "--rnd2": noise(r, c, 2) }}
        />,
      );
  return <g className="cells">{cells}</g>;
});

/** Сетка, стены (по битовым маскам layout.walls) и рамка. */
const Lines = memo(function Lines({ layout }) {
  const n = layout.size;
  const { grid, walls } = useMemo(() => {
    let grid = "";
    for (let i = 1; i < n; i++) grid += `M${i} 0V${n}M0 ${i}H${n}`;
    return { grid, walls: wallPath(layout.walls) };
  }, [layout, n]);
  return (
    <>
      <path className="grid" d={grid} />
      <path className="wall" d={walls} />
      <rect className="border" x={0} y={0} width={n} height={n} />
    </>
  );
});

function Coords({ n, margin }) {
  const items = [];
  for (let i = 0; i < n; i++)
    items.push(
      <text key={"r" + i} className="coord" x={-margin / 2} y={i + 0.5}>
        {i + 1}
      </text>,
      <text key={"c" + i} className="coord" x={i + 0.5} y={n + margin / 2}>
        {LETTERS[i]}
      </text>,
    );
  return <g>{items}</g>;
}

/** Какие клетки изменились с прошлой позиции: "place" — новый крестик, "capture" — захват. */
function useFreshCells(board, n) {
  const prevBoard = useRef(null);
  const fresh = useMemo(() => {
    const prev = prevBoard.current;
    const out = new Map();
    if (!prev || prev.length !== n) return out;
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const a = prev[r][c];
        const b = board[r][c];
        if (b && (!a || a[0] !== b[0] || a[1] !== b[1])) out.set(cellKey(r, c), { kind: a ? "capture" : "place", prev: a });
      }
    return out.size > MAX_ANIMATED ? new Map() : out;
  }, [board, n]);
  useEffect(() => {
    prevBoard.current = board;
  }, [board]);
  return fresh;
}

const NO_CELLS = new Set();

/**
 * Игровое поле в SVG.
 * layout — схема карты (размер, стены), board — позиция (null | [цвет, вид]),
 * legal — Set ключей допустимых клеток, last — [r, c] последнего действия,
 * turn — цвет ходящего (для подсказок), interactive — можно ли выбирать клетки.
 */
export default function Board({ layout, board, legal = NO_CELLS, last, turn, interactive, onCellClick }) {
  const n = layout.size;
  const [hover, setHover] = useState(null);
  const margin = 0.75;
  const pad = 0.12;
  const showLegal = interactive ? legal : NO_CELLS;
  const fresh = useFreshCells(board, n);

  const pieces = [];
  const hints = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const p = board[r][c];
      const key = cellKey(r, c);
      if (p) {
        const f = fresh.get(key);
        // Ключ зависит от фигуры: при захвате элемент создаётся заново и анимация запускается.
        pieces.push(
          <g key={`${key}:${p[0]}:${p[1]}`} className={f ? `fresh fresh--${f.kind}` : undefined}>
            {/* При захвате старый крестик остаётся под квадратом, пока его не закрасят. */}
            {f?.kind === "capture" && (
              <g className="covered">
                <Piece color={f.prev[0]} kind={f.prev[1]} r={r} c={c} />
              </g>
            )}
            <Piece color={p[0]} kind={p[1]} r={r} c={c} />
          </g>,
        );
      }
      if (showLegal.has(key))
        hints.push(
          p ? (
            <circle key={key} className="hint hint--capture" cx={c + 0.5} cy={r + 0.5} r={0.42} />
          ) : (
            <circle key={key} className="hint hint--move" cx={c + 0.5} cy={r + 0.5} r={0.15} />
          ),
        );
    }

  const ghost =
    hover && showLegal.has(cellKey(hover[0], hover[1])) ? (
      <Piece color={turn} kind={board[hover[0]][hover[1]] ? "square" : "cross"} r={hover[0]} c={hover[1]} />
    ) : null;

  const hits = [];
  if (interactive)
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        hits.push(
          <rect
            key={cellKey(r, c)}
            className={"hit" + (showLegal.has(cellKey(r, c)) ? " hit--legal" : "")}
            x={c}
            y={r}
            width={1}
            height={1}
            onMouseEnter={() => setHover([r, c])}
            onClick={() => onCellClick?.([r, c])}
          />,
        );

  return (
    <svg
      className={`board board--${n}${interactive ? " board--interactive" : ""}`}
      viewBox={`${-margin} ${-pad} ${n + margin + pad} ${n + margin + pad}`}
      onMouseLeave={() => setHover(null)}
      role="grid"
      aria-label={`Поле ${n}×${n}`}
    >
      <Cells size={n} />
      {last && <rect className="cell--last" x={last[1]} y={last[0]} width={1} height={1} />}
      <Lines layout={layout} />
      <g className="hints">{hints}</g>
      <g className="pieces">{pieces}</g>
      {ghost && <g className="ghost">{ghost}</g>}
      <Coords n={n} margin={margin} />
      <g className="hits">{hits}</g>
    </svg>
  );
}
