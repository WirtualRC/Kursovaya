import { describe, expect, it } from "vitest";
import { apiParams, nextSort, pageInfo, pageNumbers, readTableState, updateTableParams } from "./tableQuery.js";

const config = { sort: "id", filters: ["q", "status"] };
const params = (s) => new URLSearchParams(s);

describe("readTableState", () => {
  it("без параметров — значения по умолчанию", () => {
    expect(readTableState(params(""), config)).toEqual({
      sort: "id", order: "desc", limit: 25, page: 1, filters: { q: "", status: "" },
    });
  });

  it("читает параметры и отбрасывает неверные", () => {
    const s = readTableState(params("sort=rating&order=asc&limit=50&page=3&q=ann"), config);
    expect(s).toMatchObject({ sort: "rating", order: "asc", limit: 50, page: 3, filters: { q: "ann", status: "" } });
    const bad = readTableState(params("order=up&limit=7&page=-2"), config);
    expect(bad).toMatchObject({ order: "desc", limit: 25, page: 1 });
  });

  it("учитывает приставку", () => {
    const s = readTableState(params("g_page=2&page=5"), { ...config, prefix: "g_" });
    expect(s.page).toBe(2);
  });
});

describe("updateTableParams", () => {
  it("фильтр сбрасывает страницу и не трогает чужие параметры", () => {
    const next = updateTableParams(params("tab=games&page=4&q=a"), { filters: { status: "finished" } }, config);
    expect(next.toString()).toBe("tab=games&q=a&status=finished");
  });

  it("значения по умолчанию и пустые фильтры убираются из адреса", () => {
    const next = updateTableParams(params("sort=rating&q=a&limit=50"), { sort: "id", filters: { q: "" }, limit: 25 }, config);
    expect(next.toString()).toBe("");
  });

  it("смена страницы сохраняет остальное", () => {
    const next = updateTableParams(params("q=a"), { page: 3 }, config);
    expect(next.toString()).toBe("q=a&page=3");
    expect(updateTableParams(next, { page: 1 }, config).toString()).toBe("q=a");
  });
});

describe("apiParams", () => {
  it("смещение по странице и только непустые фильтры", () => {
    const state = { sort: "id", order: "desc", limit: 50, page: 3, filters: { q: "", status: "annulled" } };
    expect(apiParams(state)).toEqual({ sort: "id", order: "desc", limit: 50, offset: 100, status: "annulled" });
  });
});

describe("nextSort", () => {
  it("тот же столбец — обратный порядок, другой — порядок столбца", () => {
    expect(nextSort({ sort: "id", order: "desc" }, "id")).toEqual({ sort: "id", order: "asc" });
    expect(nextSort({ sort: "id", order: "asc" }, "id")).toEqual({ sort: "id", order: "desc" });
    expect(nextSort({ sort: "id", order: "asc" }, "rating", "desc")).toEqual({ sort: "rating", order: "desc" });
  });
});

describe("pageInfo", () => {
  it("номера строк и страниц", () => {
    expect(pageInfo(230, 50, 1)).toEqual({ from: 1, to: 50, page: 1, pages: 5 });
    expect(pageInfo(230, 50, 5)).toEqual({ from: 201, to: 230, page: 5, pages: 5 });
    expect(pageInfo(0, 25, 1)).toEqual({ from: 0, to: 0, page: 1, pages: 1 });
  });
});

describe("pageNumbers", () => {
  it("пропуски и соседние страницы", () => {
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(6, 12)).toEqual([1, "…", 5, 6, 7, "…", 12]);
    expect(pageNumbers(3, 12)).toEqual([1, 2, 3, 4, "…", 12]);
    expect(pageNumbers(12, 12)).toEqual([1, "…", 11, 12]);
  });
});
