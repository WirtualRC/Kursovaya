import { describe, expect, it } from "vitest";
import {
  formatClock, formatDelta, formatDuration, formatPoints, formatTimeControl, isoToLocalInput, localInputToIso, secondsUntil,
} from "./format.js";

describe("форматирование", () => {
  it("часы: минуты и секунды, меньше 10 секунд — с десятыми", () => {
    expect(formatClock(120)).toBe("2:00");
    expect(formatClock(299.9)).toBe("4:59");
    expect(formatClock(10)).toBe("0:10");
    expect(formatClock(7.36)).toBe("0:07,3");
    expect(formatClock(-1)).toBe("0:00,0");
    expect(formatClock(null)).toBe("–:––");
  });

  it("длительность ожидания", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65.4)).toBe("1:05");
  });

  it("контроль времени по таблице 1", () => {
    expect(formatTimeControl(120, 0)).toBe("2:00 + 0 с");
    expect(formatTimeControl(200, 0.5)).toBe("3:20 + 0,5 с");
    expect(formatTimeControl(500, 3)).toBe("8:20 + 3 с");
    expect(formatTimeControl(340, "1.0")).toBe("5:40 + 1 с");
  });

  it("изменение рейтинга со знаком", () => {
    expect(formatDelta(1500, 1512)).toBe("+12");
    expect(formatDelta(1500, 1492)).toBe("−8");
    expect(formatDelta(1500, 1500)).toBe("±0");
  });

  it("очки турнира с запятой", () => {
    expect(formatPoints(1.5)).toBe("1,5");
    expect(formatPoints("2.0")).toBe("2");
  });

  it("переводит время начала турнира между полем формы и ISO", () => {
    const iso = localInputToIso("2026-12-01T18:30");
    expect(isoToLocalInput(iso)).toBe("2026-12-01T18:30");
    expect(localInputToIso("")).toBeNull();
  });

  it("считает секунды до момента", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(secondsUntil("2026-01-01T00:00:42Z", now)).toBe(42);
    expect(secondsUntil("2025-12-31T23:59:00Z", now)).toBe(0);
    expect(secondsUntil(null, now)).toBeNull();
  });
});
