import { describe, expect, it } from "vitest";
import {
  checkLayout,
  clearWalls,
  cornersConnected,
  edgeSegment,
  emptyLayout,
  hasWall,
  layoutToJson,
  nearestEdge,
  parseLayout,
  toggleWall,
  wallCount,
} from "./layoutEdit.js";

const SIZES = [10, 11, 12, 25];

/** Закрыть стены вокруг клетки [r, c] (кроме внешней границы). */
function enclose(layout, r, c) {
  const n = layout.size;
  let out = layout;
  if (c < n - 1) out = toggleWall(out, { dir: "v", r, c });
  if (c > 0) out = toggleWall(out, { dir: "v", r, c: c - 1 });
  if (r < n - 1) out = toggleWall(out, { dir: "h", r, c });
  if (r > 0) out = toggleWall(out, { dir: "h", r: r - 1, c });
  return out;
}

describe("пустое поле", () => {
  it("закрыта только граница, крестики в углах", () => {
    const l = emptyLayout(10);
    expect(l.walls[0][0]).toBe(1 | 8);
    expect(l.walls[0][9]).toBe(1 | 2);
    expect(l.walls[9][9]).toBe(2 | 4);
    expect(l.walls[5][5]).toBe(0);
    expect(l.pieces).toEqual([
      { cell: [0, 0], color: "blue", kind: "cross" },
      { cell: [9, 9], color: "red", kind: "cross" },
    ]);
    expect(wallCount(l.walls)).toEqual({ count: 0, max: 180 });
    expect(() => checkLayout(l, SIZES)).not.toThrow();
  });

  it("очистка убирает внутренние стены", () => {
    const l = toggleWall(emptyLayout(10), { dir: "h", r: 3, c: 3 });
    expect(clearWalls(l).walls).toEqual(emptyLayout(10).walls);
  });
});

describe("стены", () => {
  it("вертикальная стена меняет маски обеих клеток и снимается повторно", () => {
    const l0 = emptyLayout(10);
    const l1 = toggleWall(l0, { dir: "v", r: 2, c: 4 });
    expect(l1.walls[2][4]).toBe(2);
    expect(l1.walls[2][5]).toBe(8);
    expect(l0.walls[2][4]).toBe(0); // исходная схема не меняется
    expect(hasWall(l1.walls, { dir: "v", r: 2, c: 4 })).toBe(true);
    expect(toggleWall(l1, { dir: "v", r: 2, c: 4 }).walls).toEqual(l0.walls);
    expect(() => checkLayout(l1, SIZES)).not.toThrow();
  });

  it("горизонтальная стена", () => {
    const l = toggleWall(emptyLayout(10), { dir: "h", r: 0, c: 0 });
    expect(l.walls[0][0]).toBe(1 | 8 | 4);
    expect(l.walls[1][0]).toBe(8 | 1);
    expect(wallCount(l.walls).count).toBe(1);
  });

  it("отрезок стены в координатах поля", () => {
    expect(edgeSegment({ dir: "v", r: 2, c: 4 })).toEqual([5, 2, 5, 3]);
    expect(edgeSegment({ dir: "h", r: 2, c: 4 })).toEqual([4, 3, 5, 3]);
  });
});

describe("ближайшая стена", () => {
  it("выбирает ближайшую сторону клетки", () => {
    expect(nearestEdge(10, 3.9, 5.5)).toEqual({ dir: "v", r: 5, c: 3 });
    expect(nearestEdge(10, 3.1, 5.5)).toEqual({ dir: "v", r: 5, c: 2 });
    expect(nearestEdge(10, 3.5, 5.1)).toEqual({ dir: "h", r: 4, c: 3 });
    expect(nearestEdge(10, 3.5, 5.95)).toEqual({ dir: "h", r: 5, c: 3 });
  });

  it("внешнюю границу не предлагает", () => {
    expect(nearestEdge(10, 0.05, 5.5)).toBeNull();
    expect(nearestEdge(10, 9.95, 5.5)).toBeNull();
    expect(nearestEdge(10, 5.5, 10)).toBeNull();
    expect(nearestEdge(10, -1, 5)).toBeNull();
  });
});

describe("связность углов", () => {
  it("пустое поле связно", () => {
    expect(cornersConnected(emptyLayout(10))).toBe(true);
  });

  it("замкнутый угол отрезан", () => {
    expect(cornersConnected(enclose(emptyLayout(10), 0, 0))).toBe(false);
    expect(cornersConnected(enclose(emptyLayout(10), 9, 9))).toBe(false);
  });

  it("сплошная стена поперёк поля разделяет углы, проход в ней соединяет", () => {
    let l = emptyLayout(10);
    for (let c = 0; c < 10; c++) l = toggleWall(l, { dir: "h", r: 4, c });
    expect(cornersConnected(l)).toBe(false);
    expect(cornersConnected(toggleWall(l, { dir: "h", r: 4, c: 7 }))).toBe(true);
  });
});

describe("файл схемы", () => {
  it("запись и чтение возвращают ту же схему", () => {
    const l = toggleWall(emptyLayout(12), { dir: "v", r: 1, c: 1 });
    expect(parseLayout(layoutToJson(l), SIZES)).toEqual(l);
  });

  it("лишние поля отбрасываются", () => {
    const l = { ...emptyLayout(10), name: "x" };
    expect(checkLayout(l, SIZES)).toEqual(emptyLayout(10));
  });

  const broken = (change) => {
    const l = JSON.parse(JSON.stringify(emptyLayout(10)));
    change(l);
    return () => checkLayout(l, SIZES);
  };

  it("понятные ошибки", () => {
    expect(() => parseLayout("{", SIZES)).toThrow("не является JSON");
    expect(() => checkLayout([], SIZES)).toThrow("JSON-объектом");
    expect(broken((l) => delete l.walls)).toThrow("нет поля «walls»");
    expect(broken((l) => (l.size = 9))).toThrow("Недопустимый размер поля 9");
    expect(broken((l) => l.walls.pop())).toThrow("10×10");
    expect(broken((l) => (l.walls[3][3] = 16))).toThrow("от 0 до 15");
    expect(broken((l) => (l.walls[0][4] = 0))).toThrow("граница не закрыта");
    expect(broken((l) => (l.walls[3][3] = 2))).toThrow("описана только у одной");
    expect(broken((l) => (l.pieces = {}))).toThrow("списком фигур");
    expect(broken((l) => (l.pieces[0].color = "green"))).toThrow("Неизвестный цвет");
    expect(broken((l) => (l.pieces[1].cell = [10, 9]))).toThrow("вне поля");
    expect(broken((l) => l.pieces.push({ cell: [0, 0], color: "red", kind: "square" }))).toThrow("Две фигуры");
    expect(broken((l) => (l.pieces[0].kind = "square"))).toThrow("синий крестик");
    expect(broken((l) => l.pieces.pop())).toThrow("красный крестик");
  });
});
