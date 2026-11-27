import { describe, expect, it } from "vitest";
import { actionName, cellName, opponent, wallPath, wallSegments } from "./cells.js";
import { applyAction, countPieces, initialPosition, positionAt } from "./position.js";
import { groupBySeries, lastCell } from "./series.js";
import { clockLeft, clocksAt } from "./clocks.js";
import { resultScore, resultTitle, mapTitle, reasonText } from "./labels.js";
import { withConnection, withOver, withUpdate } from "./liveGame.js";

/** Карта n×n без внутренних стен: у граничных клеток выставлены биты внешней рамки. */
function openLayout(n) {
  const walls = Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) => (r === 0 ? 1 : 0) | (c === n - 1 ? 2 : 0) | (r === n - 1 ? 4 : 0) | (c === 0 ? 8 : 0)),
  );
  return {
    size: n,
    walls,
    pieces: [
      { cell: [0, 0], color: "blue", kind: "cross" },
      { cell: [n - 1, n - 1], color: "red", kind: "cross" },
    ],
  };
}

const act = (n, color, cell, kind = "place", clock = 100) => ({ n, series: Math.ceil(n / 3), color, cell, kind, clock });

describe("клетки", () => {
  it("обозначает столбцы буквами без I", () => {
    expect(cellName([0, 0])).toBe("A1");
    expect(cellName([12, 8])).toBe("J13");
    expect(cellName([24, 24])).toBe("Z25");
  });

  it("отмечает захват знаком ×", () => {
    expect(actionName({ cell: [12, 9], kind: "capture" })).toBe("×K13");
    expect(actionName({ cell: [2, 2], kind: "place" })).toBe("C3");
  });

  it("находит соперника", () => {
    expect(opponent("blue")).toBe("red");
    expect(opponent("red")).toBe("blue");
  });
});

describe("стены", () => {
  it("не рисует внешнюю рамку как внутренние стены", () => {
    expect(wallSegments(openLayout(10).walls)).toEqual([]);
  });

  it("берёт стену между клетками один раз", () => {
    const { walls } = openLayout(3);
    walls[0][0] |= 2; // справа от A1
    walls[0][1] |= 8; // слева от B1 — та же стена
    walls[1][1] |= 4; // снизу от B2
    walls[2][1] |= 1;
    expect(wallSegments(walls)).toEqual([
      [1, 0, 1, 1],
      [1, 2, 2, 2],
    ]);
    expect(wallPath(walls)).toBe("M1 0L1 1M1 2L2 2");
  });

  it("находит стену, описанную только у одной клетки", () => {
    const { walls } = openLayout(3);
    walls[1][2] |= 1; // сверху от C2
    expect(wallSegments(walls)).toEqual([[2, 1, 3, 1]]);
  });
});

describe("позиция", () => {
  const layout = openLayout(10);

  it("начинается с фигур карты", () => {
    const b = initialPosition(layout);
    expect(b[0][0]).toEqual(["blue", "cross"]);
    expect(b[9][9]).toEqual(["red", "cross"]);
    expect(countPieces(b)).toEqual({ blue: 1, red: 1 });
  });

  it("ставит крестики и превращает захваченные крестики в квадраты", () => {
    const actions = [act(1, "blue", [1, 1]), act(2, "blue", [2, 2]), act(3, "blue", [3, 3]), act(4, "red", [3, 3], "capture")];
    const b = positionAt(layout, actions);
    expect(b[3][3]).toEqual(["red", "square"]);
    expect(b[2][2]).toEqual(["blue", "cross"]);
    expect(countPieces(b)).toEqual({ blue: 3, red: 2 });
  });

  it("строит позицию после любого числа действий", () => {
    const actions = [act(1, "blue", [1, 1]), act(2, "blue", [2, 2])];
    expect(positionAt(layout, actions, 0)[1][1]).toBeNull();
    expect(positionAt(layout, actions, 1)[1][1]).toEqual(["blue", "cross"]);
    expect(positionAt(layout, actions, 1)[2][2]).toBeNull();
    expect(positionAt(layout, actions, 99)[2][2]).toEqual(["blue", "cross"]);
  });

  it("не меняет карту при построении позиции", () => {
    const b = initialPosition(layout);
    applyAction(b, act(1, "blue", [0, 1]));
    expect(initialPosition(layout)[0][1]).toBeNull();
  });
});

describe("запись по сериям", () => {
  it("группирует действия по три", () => {
    const actions = [1, 2, 3].map((n) => act(n, "blue", [n, n])).concat([act(4, "red", [8, 8])]);
    const groups = groupBySeries(actions);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ series: 1, color: "blue" });
    expect(groups[0].actions).toHaveLength(3);
    expect(groups[1]).toMatchObject({ series: 2, color: "red" });
  });

  it("находит последнее действие позиции", () => {
    const actions = [act(1, "blue", [1, 1]), act(2, "blue", [2, 2])];
    expect(lastCell(actions, 0)).toBeNull();
    expect(lastCell(actions, 2)).toEqual([2, 2]);
  });
});

describe("часы", () => {
  it("вычитают прошедшее время только у идущих часов", () => {
    expect(clockLeft({ left: 100, running: true }, 2.5)).toBe(97.5);
    expect(clockLeft({ left: 100, running: false }, 2.5)).toBe(100);
    expect(clockLeft({ left: 1, running: true }, 5)).toBe(0);
  });

  it("показывают остаток на выбранном действии записи", () => {
    const actions = [act(1, "blue", [1, 1], "place", 118.5), act(2, "blue", [2, 2], "place", 117), act(4, "red", [8, 8], "place", 119)];
    expect(clocksAt(actions, 0, 120)).toEqual({ blue: 120, red: 120 });
    expect(clocksAt(actions, 2, 120)).toEqual({ blue: 117, red: 120 });
    expect(clocksAt(actions, 3, 120)).toEqual({ blue: 117, red: 119 });
  });
});

describe("подписи", () => {
  it("показывают итог с точки зрения игрока и наблюдателя", () => {
    expect(resultTitle({ winner: "blue" }, "blue")).toBe("Вы победили");
    expect(resultTitle({ winner: "blue" }, "red")).toBe("Вы проиграли");
    expect(resultTitle({ winner: "red" })).toBe("Победа красных");
    expect(resultTitle({ winner: null }, "red")).toBe("Ничья");
  });

  it("пишут счёт встречи", () => {
    expect(resultScore({ winner: "blue" })).toBe("1 : 0");
    expect(resultScore({ winner: "red" })).toBe("0 : 1");
    expect(resultScore({ winner: null })).toBe("½ : ½");
  });

  it("называют карты и причины", () => {
    expect(mapTitle({ name: null, size: 12 })).toBe("Случайная карта");
    expect(mapTitle({ name: "Соты", size: 12 })).toBe("Соты");
    expect(reasonText("technical")).toBe("техническое поражение");
  });
});

describe("состояние идущей партии", () => {
  const clocks = { blue: { left: 100, running: true }, red: { left: 120, running: false } };
  const game = { status: "in_progress", actions: [act(1, "blue", [1, 1])], turn: "blue", series: 1, actions_left: 2, clocks, draw_offer: "red" };

  it("дописывает следующее действие", () => {
    const next = withUpdate(game, { action: act(2, "blue", [2, 2]), turn: "blue", series: 1, actions_left: 1, clocks });
    expect(next.actions).toHaveLength(2);
    expect(next.actions_left).toBe(1);
    expect(game.actions).toHaveLength(1);
  });

  it("пропускает уже известное действие и замечает пропущенное", () => {
    expect(withUpdate(game, { action: act(1, "blue", [1, 1]) })).toBe(game);
    expect(withUpdate(game, { action: act(3, "blue", [3, 3]) })).toBeNull();
  });

  it("останавливает часы и снимает предложение ничьей в конце партии", () => {
    const over = withOver(game, { result: { winner: "red", reason: "resign" }, rating_changes: null, clocks });
    expect(over.status).toBe("finished");
    expect(over.clocks.blue.running).toBe(false);
    expect(over.draw_offer).toBeNull();
  });

  it("отмечает обрыв соединения игрока", () => {
    const g = withConnection({ ...game, connection: { blue: { connected: true, deadline: null }, red: { connected: true, deadline: null } } }, {
      color: "red",
      connected: false,
      deadline: "2026-01-01T00:01:00Z",
    });
    expect(g.connection.red).toEqual({ connected: false, deadline: "2026-01-01T00:01:00Z" });
    expect(g.connection.blue.connected).toBe(true);
  });
});
