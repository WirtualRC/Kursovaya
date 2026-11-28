import { describe, expect, it } from "vitest";
import { applyAction, countPieces, initialPosition } from "../game/position.js";
import { SHOWCASE_GAMES, colorAt, stepDelay } from "./showcase.js";

describe("показательные партии", () => {
  it("цвет действия — по сериям из трёх, синие начинают", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(colorAt)).toEqual(["blue", "blue", "blue", "red", "red", "red", "blue"]);
  });

  it("пауза длиннее перед первой серией и между сериями", () => {
    expect(stepDelay(0)).toBeGreaterThan(stepDelay(1));
    expect(stepDelay(3)).toBe(stepDelay(0));
  });

  it("в файле есть несколько партий", () => {
    expect(SHOWCASE_GAMES.length).toBeGreaterThanOrEqual(4);
  });

  it.each(SHOWCASE_GAMES.map((g, i) => [i, g]))("партия %i согласована с полем и итогом", (_, game) => {
    const board = initialPosition(game.layout);
    for (const action of game.actions) {
      const [r, c] = action.cell;
      const target = board[r][c];
      // Постановка — в пустую клетку, захват — только крестика соперника.
      if (action.kind === "place") expect(target).toBeNull();
      else expect(target).toEqual([action.color === "blue" ? "red" : "blue", "cross"]);
      applyAction(board, action);
    }
    expect(countPieces(board)).toEqual(game.score);
    const { blue, red } = game.score;
    expect(game.result.winner).toBe(blue > red ? "blue" : "red");
  });
});
