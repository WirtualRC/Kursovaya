import { describe, expect, it } from "vitest";
import { niceTicks, plural, shortDay } from "./charts.js";

describe("niceTicks", () => {
  it("круглый шаг от нуля", () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(10)).toEqual([0, 5, 10]);
    expect(niceTicks(130)).toEqual([0, 50, 100, 150]);
  });
});

describe("plural", () => {
  const forms = ["партия", "партии", "партий"];
  it("склоняет по последним цифрам", () => {
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111, 0].map((n) => plural(n, forms))).toEqual([
      "партия", "партии", "партий", "партий", "партий", "партия", "партии", "партий", "партий", "партий",
    ]);
  });
});

describe("shortDay", () => {
  it("день и месяц", () => expect(shortDay("2026-11-05")).toBe("05.11"));
});
