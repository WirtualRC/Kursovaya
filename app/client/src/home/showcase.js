// Показательные партии для анимации на главной странице. Файл showcase.json создаёт
// app/server/tools/make_showcase.py: схема поля, действия [r, c, захват], итог и вымышленные игроки.
import SHOWCASE from "./showcase.json";

const ACTIONS_PER_SERIES = 3;

/** Цвет действия по его номеру (с 0): серии по три действия, синие начинают.
 *  Серия обрывается только окончанием партии, поэтому цвет определяется номером. */
export const colorAt = (i) => (Math.floor(i / ACTIONS_PER_SERIES) % 2 === 0 ? "blue" : "red");

/** Партия в виде, понятном position.js и Board: действия {color, cell, kind}. */
export function toGame(entry) {
  return {
    layout: entry.layout,
    actions: entry.moves.map(([r, c, capture], i) => ({
      color: colorAt(i),
      cell: [r, c],
      kind: capture ? "capture" : "place",
    })),
    result: entry.result,
    score: entry.score,
    blue: entry.blue,
    red: entry.red,
  };
}

export const SHOWCASE_GAMES = SHOWCASE.map(toGame);

// Темп показа: действия серии идут подряд, между сериями — короткая пауза
// (в среднем около 11 действий в секунду).
export const STEP_MS = 70;
export const SERIES_PAUSE_MS = 150;

/** Пауза перед действием с номером ply (с 0). */
export const stepDelay = (ply) => (ply % ACTIONS_PER_SERIES === 0 ? SERIES_PAUSE_MS : STEP_MS);
