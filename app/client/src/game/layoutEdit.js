// Чистые функции редактора карт: пустое поле, стены между клетками, связность углов,
// чтение и запись JSON-файла схемы. Формат схемы — Layout из app/API.md.
import { WALL_BOTTOM, WALL_LEFT, WALL_RIGHT, WALL_TOP } from "./cells.js";

/**
 * Внутренняя стена поля — граница двух соседних клеток.
 * dir "v" — вертикальная, между [r, c] и [r, c + 1]; dir "h" — горизонтальная, между [r, c] и [r + 1, c].
 */
export const edgeKey = (edge) => `${edge.dir}${edge.r},${edge.c}`;

/** Стартовые крестики: синий в левом верхнем углу, красный в правом нижнем. */
export function startPieces(n) {
  return [
    { cell: [0, 0], color: "blue", kind: "cross" },
    { cell: [n - 1, n - 1], color: "red", kind: "cross" },
  ];
}

/** Маска клетки, у которой закрыты только стороны на внешней границе поля. */
function borderMask(r, c, n) {
  return (r === 0 ? WALL_TOP : 0) | (c === n - 1 ? WALL_RIGHT : 0) | (r === n - 1 ? WALL_BOTTOM : 0) | (c === 0 ? WALL_LEFT : 0);
}

/** Поле n×n без внутренних стен: только граница и стартовые крестики. */
export function emptyLayout(n) {
  const walls = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => borderMask(r, c, n)));
  return { size: n, walls, pieces: startPieces(n) };
}

/** Убрать все внутренние стены, сохранив размер и фигуры. */
export function clearWalls(layout) {
  return { ...emptyLayout(layout.size), pieces: layout.pieces };
}

/** Две клетки по сторонам стены и биты, которые она занимает у каждой из них. */
function edgeSides(edge) {
  const { dir, r, c } = edge;
  return dir === "v"
    ? [[r, c, WALL_RIGHT], [r, c + 1, WALL_LEFT]]
    : [[r, c, WALL_BOTTOM], [r + 1, c, WALL_TOP]];
}

/** Есть ли стена. Стена у согласованной схемы отмечена у обеих клеток; достаточно одной. */
export function hasWall(walls, edge) {
  return edgeSides(edge).some(([r, c, bit]) => Boolean(walls[r][c] & bit));
}

/** Поставить или убрать стену: меняются маски обеих клеток, схема остаётся согласованной.
 *  Возвращает новую схему, исходная не меняется. */
export function toggleWall(layout, edge) {
  const on = !hasWall(layout.walls, edge);
  const walls = layout.walls.map((row) => row.slice());
  for (const [r, c, bit] of edgeSides(edge)) walls[r][c] = on ? walls[r][c] | bit : walls[r][c] & ~bit;
  return { ...layout, walls };
}

/** Отрезок стены в координатах поля: [x1, y1, x2, y2] (x — столбец, y — строка). */
export function edgeSegment({ dir, r, c }) {
  return dir === "v" ? [c + 1, r, c + 1, r + 1] : [c, r + 1, c + 1, r + 1];
}

/**
 * Ближайшая к точке (x, y) сторона клетки, если это внутренняя стена; на внешней границе — null.
 * x, y — координаты в клетках (0..n). Так по стене удобно попадать даже на поле 25×25:
 * не нужно целиться в тонкую линию, достаточно щёлкнуть в клетке ближе к нужной стороне.
 */
export function nearestEdge(n, x, y) {
  if (!(x >= 0 && y >= 0 && x <= n && y <= n)) return null;
  const c = Math.min(Math.floor(x), n - 1);
  const r = Math.min(Math.floor(y), n - 1);
  const dx = x - c;
  const dy = y - r;
  const sides = [
    [dy, r > 0 ? { dir: "h", r: r - 1, c } : null],
    [1 - dx, c < n - 1 ? { dir: "v", r, c } : null],
    [1 - dy, r < n - 1 ? { dir: "h", r, c } : null],
    [dx, c > 0 ? { dir: "v", r, c: c - 1 } : null],
  ];
  let best = sides[0];
  for (const side of sides) if (side[0] < best[0]) best = side;
  return best[1];
}

/** Число внутренних стен и их наибольшее возможное число: 2·n·(n − 1). */
export function wallCount(walls) {
  const n = walls.length;
  let count = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (c < n - 1 && hasWall(walls, { dir: "v", r, c })) count++;
      if (r < n - 1 && hasWall(walls, { dir: "h", r, c })) count++;
    }
  return { count, max: 2 * n * (n - 1) };
}

/** Соседи клетки, к которым можно пройти через открытую сторону. */
function openNeighbours(walls, r, c) {
  const n = walls.length;
  const out = [];
  if (c < n - 1 && !hasWall(walls, { dir: "v", r, c })) out.push([r, c + 1]);
  if (c > 0 && !hasWall(walls, { dir: "v", r, c: c - 1 })) out.push([r, c - 1]);
  if (r < n - 1 && !hasWall(walls, { dir: "h", r, c })) out.push([r + 1, c]);
  if (r > 0 && !hasWall(walls, { dir: "h", r: r - 1, c })) out.push([r - 1, c]);
  return out;
}

/** Связаны ли стартовые углы: поиск в ширину от [0, 0] через открытые стороны клеток.
 *  Несвязное поле допустимо правилами, но игроки тогда не встретятся — это повод предупредить. */
export function cornersConnected(layout) {
  const n = layout.size;
  const seen = new Set(["0,0"]);
  const queue = [[0, 0]];
  while (queue.length) {
    const [r, c] = queue.shift();
    if (r === n - 1 && c === n - 1) return true;
    for (const [nr, nc] of openNeighbours(layout.walls, r, c)) {
      const key = nr + "," + nc;
      if (!seen.has(key)) {
        seen.add(key);
        queue.push([nr, nc]);
      }
    }
  }
  return false;
}

const isInt = (v) => Number.isInteger(v);

function checkWalls(walls, n) {
  if (!Array.isArray(walls) || walls.length !== n || walls.some((row) => !Array.isArray(row) || row.length !== n))
    throw new Error(`Массив стен должен иметь размер ${n}×${n}`);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const m = walls[r][c];
      if (!isInt(m) || m < 0 || m > 15) throw new Error(`Маска стен клетки [${r}, ${c}] должна быть целым числом от 0 до 15`);
    }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const need = borderMask(r, c, n);
      if ((walls[r][c] & need) !== need) throw new Error(`Внешняя граница не закрыта у клетки [${r}, ${c}]`);
      if (c < n - 1 && Boolean(walls[r][c] & WALL_RIGHT) !== Boolean(walls[r][c + 1] & WALL_LEFT))
        throw new Error(`Стена между клетками [${r}, ${c}] и [${r}, ${c + 1}] описана только у одной из них`);
      if (r < n - 1 && Boolean(walls[r][c] & WALL_BOTTOM) !== Boolean(walls[r + 1][c] & WALL_TOP))
        throw new Error(`Стена между клетками [${r}, ${c}] и [${r + 1}, ${c}] описана только у одной из них`);
    }
}

function checkPieces(pieces, n) {
  if (!Array.isArray(pieces)) throw new Error("Поле «pieces» должно быть списком фигур");
  const occupied = new Map();
  pieces.forEach((p, i) => {
    const no = i + 1;
    if (!p || typeof p !== "object" || !("cell" in p && "color" in p && "kind" in p))
      throw new Error(`Фигура № ${no} должна быть объектом с полями cell, color, kind`);
    const { cell, color, kind } = p;
    if (!Array.isArray(cell) || cell.length !== 2 || !cell.every(isInt))
      throw new Error(`Клетка фигуры № ${no} должна быть парой чисел [строка, столбец]`);
    const [r, c] = cell;
    if (r < 0 || c < 0 || r >= n || c >= n) throw new Error(`Фигура № ${no} вне поля: [${r}, ${c}]`);
    if (color !== "blue" && color !== "red") throw new Error(`Неизвестный цвет фигуры № ${no}: ${JSON.stringify(color)}`);
    if (kind !== "cross" && kind !== "square") throw new Error(`Неизвестный вид фигуры № ${no}: ${JSON.stringify(kind)}`);
    if (occupied.has(r + "," + c)) throw new Error(`Две фигуры в клетке [${r}, ${c}]`);
    occupied.set(r + "," + c, color + " " + kind);
  });
  if (occupied.get("0,0") !== "blue cross") throw new Error("В левом верхнем углу [0, 0] должен стоять синий крестик");
  if (occupied.get(`${n - 1},${n - 1}`) !== "red cross")
    throw new Error(`В правом нижнем углу [${n - 1}, ${n - 1}] должен стоять красный крестик`);
}

/**
 * Проверка схемы поля — те же условия, что на сервере (mapschema.py), чтобы ошибку в файле
 * было видно сразу, а не после отправки. sizes — допустимые размеры поля.
 * Возвращает схему только с нужными полями; при ошибке бросает Error с понятным сообщением.
 */
export function checkLayout(data, sizes) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Схема поля должна быть JSON-объектом");
  for (const key of ["size", "walls", "pieces"]) if (!(key in data)) throw new Error(`В схеме поля нет поля «${key}»`);
  const n = data.size;
  if (!isInt(n) || !sizes.includes(n)) throw new Error(`Недопустимый размер поля ${JSON.stringify(n)}; допустимые: ${sizes.join(", ")}`);
  checkWalls(data.walls, n);
  checkPieces(data.pieces, n);
  return {
    size: n,
    walls: data.walls.map((row) => row.slice()),
    pieces: data.pieces.map(({ cell, color, kind }) => ({ cell: [cell[0], cell[1]], color, kind })),
  };
}

/** Схема из текста JSON-файла; при ошибке — Error с сообщением для пользователя. */
export function parseLayout(text, sizes) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Файл не является JSON");
  }
  return checkLayout(data, sizes);
}

/** Текст JSON-файла схемы: строка стен — одна строка файла, так файл удобно читать и править вручную. */
export function layoutToJson(layout) {
  const rows = layout.walls.map((row) => "    " + JSON.stringify(row)).join(",\n");
  const pieces = layout.pieces.map((p) => "    " + JSON.stringify(p)).join(",\n");
  return `{\n  "size": ${layout.size},\n  "walls": [\n${rows}\n  ],\n  "pieces": [\n${pieces}\n  ]\n}\n`;
}
