import { describe, expect, it } from "vitest";
import {
  challengeChoice, challengeMapLabel, choiceFromStatus, choicePayload, closedMessage, countdown, findByName, queueMapLabel, removeChallenge, sameChoice,
  poolChoice, randomChoice, timeLeftShare, upsertChallenge,
} from "./challenges.js";

const NOW = Date.parse("2026-01-01T00:00:00Z");
const challenge = (id, extra = {}) => ({ id, from: { username: "alice" }, to: { username: "bob" }, map: null, random_size: 12, ...extra });

describe("вызовы и экран «Играть»", () => {
  it("выбор карты превращается в данные события", () => {
    expect(choicePayload(randomChoice(12))).toEqual({ random_size: 12 });
    expect(choicePayload(poolChoice(3))).toEqual({ map_id: 3 });
    expect(choicePayload(null)).toBeNull();
  });

  it("сравнивает выбор карты", () => {
    expect(sameChoice(randomChoice(12), randomChoice(12))).toBe(true);
    expect(sameChoice(randomChoice(12), randomChoice(14))).toBe(false);
    expect(sameChoice(poolChoice(3), randomChoice(12))).toBe(false);
    expect(sameChoice(null, poolChoice(3))).toBe(false);
  });

  it("восстанавливает выбор карты из состояния очереди", () => {
    expect(choiceFromStatus({ in_queue: true, map_id: null, random_size: 12 })).toEqual(randomChoice(12));
    expect(choiceFromStatus({ in_queue: true, map_id: 4, random_size: null })).toEqual(poolChoice(4));
    expect(choiceFromStatus({ in_queue: false })).toBeNull();
    expect(choiceFromStatus(null)).toBeNull();
  });

  it("восстанавливает выбор карты вызова", () => {
    expect(challengeChoice(challenge(1))).toEqual(randomChoice(12));
    expect(challengeChoice(challenge(1, { map: { id: 2, name: "Лабиринт", size: 10 }, random_size: null }))).toEqual(poolChoice(2));
  });

  it("подписывает карту вызова", () => {
    expect(challengeMapLabel(challenge(1))).toBe("случайная карта 12×12");
    expect(challengeMapLabel(challenge(1, { map: { id: 2, name: "Лабиринт", size: 10 }, random_size: null }))).toBe(
      "карта «Лабиринт» 10×10",
    );
  });

  it("подписывает карту в состоянии поиска", () => {
    const pool = [{ id: 5, name: "Крепость", size: 14 }];
    expect(queueMapLabel({ map_id: 5 }, pool)).toBe("Крепость · 14×14");
    expect(queueMapLabel({ map_id: 9 }, pool)).toBe("Карта пула");
    expect(queueMapLabel({ map_id: null, random_size: 12 }, pool)).toBe("Случайная карта · 12×12");
    expect(queueMapLabel(null)).toBe("");
  });

  it("считает обратный отсчёт с округлением вверх", () => {
    expect(countdown("2026-01-01T00:01:00Z", NOW)).toBe("1:00");
    expect(countdown("2026-01-01T00:00:47.200Z", NOW)).toBe("0:48");
    expect(countdown("2025-12-31T23:59:00Z", NOW)).toBe("0:00");
    expect(countdown(null, NOW)).toBe("0:00");
  });

  it("считает долю оставшегося времени", () => {
    expect(timeLeftShare("2026-01-01T00:00:30Z", 60, NOW)).toBe(0.5);
    expect(timeLeftShare("2025-12-31T23:59:00Z", 60, NOW)).toBe(0);
    expect(timeLeftShare("2026-01-01T00:05:00Z", 60, NOW)).toBe(1);
  });

  it("добавляет и убирает вызовы без повторов", () => {
    const list = upsertChallenge(upsertChallenge([], challenge(1)), challenge(2));
    expect(list.map((c) => c.id)).toEqual([1, 2]);
    expect(upsertChallenge(list, challenge(1, { random_size: 14 })).map((c) => c.id)).toEqual([2, 1]);
    expect(removeChallenge(list, 1).map((c) => c.id)).toEqual([2]);
  });

  it("объясняет, почему закрыт отправленный вызов", () => {
    const opts = { outgoing: true, opponent: "bob" };
    expect(closedMessage("declined", opts)).toBe("bob отклонил вызов.");
    expect(closedMessage("expired", opts)).toMatch(/истёк/);
    expect(closedMessage("offline", opts)).toMatch(/ушёл с сайта/);
    expect(closedMessage("failed", opts)).toMatch(/Не удалось/);
    expect(closedMessage("cancelled", opts)).toBeNull(); // отменили сами
    expect(closedMessage("accepted", opts)).toBeNull(); // сразу переход в партию
  });

  it("объясняет, почему закрыт входящий вызов", () => {
    const opts = { outgoing: false, opponent: "alice" };
    expect(closedMessage("cancelled", opts)).toBe("alice отменил вызов.");
    expect(closedMessage("expired", opts)).toBe("Вызов от alice истёк.");
    expect(closedMessage("declined", opts)).toBeNull(); // отклонили сами
  });

  it("находит игрока по имени без учёта регистра", () => {
    const results = [{ username: "Spore" }, { username: "spore_2" }];
    expect(findByName(results, "spore")).toEqual({ username: "Spore" });
    expect(findByName(results, "nobody")).toBeNull();
  });
});
