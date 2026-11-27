// Позиция на поле. Сервер её не передаёт: клиент строит её из начальных фигур карты
// (layout.pieces) и записи партии (actions). Клетка позиции — null или [цвет, вид фигуры].

/** Позиция с начальными фигурами карты. */
export function initialPosition(layout) {
  const board = Array.from({ length: layout.size }, () => Array(layout.size).fill(null));
  for (const p of layout.pieces) board[p.cell[0]][p.cell[1]] = [p.color, p.kind];
  return board;
}

/** Применить действие к позиции на месте: постановка — крестик, захват — квадрат цвета действующего. */
export function applyAction(board, action) {
  const [r, c] = action.cell;
  board[r][c] = [action.color, action.kind === "capture" ? "square" : "cross"];
  return board;
}

/** Позиция после первых `ply` действий партии. */
export function positionAt(layout, actions, ply = actions.length) {
  const board = initialPosition(layout);
  for (let i = 0; i < ply && i < actions.length; i++) applyAction(board, actions[i]);
  return board;
}

/** Число фигур каждого цвета: крестик и квадрат дают по очку своему цвету. */
export function countPieces(board) {
  const n = { blue: 0, red: 0 };
  for (const row of board) for (const p of row) if (p) n[p[0]]++;
  return n;
}
