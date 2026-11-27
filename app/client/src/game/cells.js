// Клетки поля и их обозначения.

/** Буквы столбцов: без I, как в го, — чтобы не путать с единицей. */
export const LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZ";

/** Биты маски стен клетки (Layout.walls). */
export const WALL_TOP = 1;
export const WALL_RIGHT = 2;
export const WALL_BOTTOM = 4;
export const WALL_LEFT = 8;

export const COLORS = ["blue", "red"];

export const opponent = (color) => (color === "blue" ? "red" : "blue");

/** «C3» для клетки [2, 2]. */
export const cellName = ([r, c]) => LETTERS[c] + (r + 1);

/** Запись действия: захват отмечается «×» перед клеткой. */
export const actionName = (action) => (action.kind === "capture" ? "×" : "") + cellName(action.cell);

/** Ключ клетки для Set/Map. */
export const cellKey = (r, c) => r + "," + c;

/** Отрезки внутренних стен поля: [[x1, y1, x2, y2]] в координатах клеток.
 *  Стена между соседями описана у обеих клеток, поэтому берём её один раз — справа и снизу от клетки,
 *  а внешнюю рамку рисует само поле. */
export function wallSegments(walls) {
  const n = walls.length;
  const out = [];
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      if (c < n - 1 && (walls[r][c] & WALL_RIGHT || walls[r][c + 1] & WALL_LEFT)) out.push([c + 1, r, c + 1, r + 1]);
      if (r < n - 1 && (walls[r][c] & WALL_BOTTOM || walls[r + 1][c] & WALL_TOP)) out.push([c, r + 1, c + 1, r + 1]);
    }
  return out;
}

/** Те же стены в виде атрибута d для SVG-пути. */
export function wallPath(walls) {
  return wallSegments(walls)
    .map(([x1, y1, x2, y2]) => `M${x1} ${y1}L${x2} ${y2}`)
    .join("");
}
