// Состояние постраничной таблицы в строке адреса: сортировка, страница, размер страницы, фильтры.
// Чистые функции без React — их использует useTableQuery, их же проверяют тесты.
//
// config = { prefix?, sort, order?, limit?, filters?: string[] }:
//   prefix — приставка параметров, если на странице несколько таблиц (например, "g_");
//   sort / order / limit — значения по умолчанию (в адрес не пишутся);
//   filters — имена фильтров (параметры сервера: q, status, from, ...).

export const PAGE_SIZES = [25, 50, 100];
export const DEFAULT_LIMIT = 25;

const name = (config, key) => (config.prefix ?? "") + key;
const defaults = (config) => ({ order: "desc", limit: DEFAULT_LIMIT, filters: [], ...config });

/** Прочитать состояние таблицы из URLSearchParams. */
export function readTableState(params, config) {
  const c = defaults(config);
  const get = (key) => params.get(name(c, key));
  const order = get("order");
  const limit = Number(get("limit"));
  const page = Math.floor(Number(get("page")));
  const filters = {};
  for (const f of c.filters) filters[f] = get(f) ?? "";
  return {
    sort: get("sort") || c.sort,
    order: order === "asc" || order === "desc" ? order : c.order,
    limit: PAGE_SIZES.includes(limit) ? limit : c.limit,
    page: page > 1 ? page : 1,
    filters,
  };
}

/**
 * Новые параметры адреса после изменения состояния.
 * changes — {sort?, order?, limit?, page?, filters?: {имя: значение}}.
 * Смена сортировки, размера страницы или фильтра возвращает на первую страницу:
 * прежний номер страницы при другом наборе строк ничего не значит.
 * Значения по умолчанию и пустые фильтры из адреса убираются; чужие параметры (tab и т. п.) остаются.
 */
export function updateTableParams(params, changes, config) {
  const c = defaults(config);
  const next = new URLSearchParams(params);
  const put = (key, value, fallback) => {
    if (value === undefined) return;
    if (value === null || value === "" || String(value) === String(fallback)) next.delete(name(c, key));
    else next.set(name(c, key), value);
  };
  put("sort", changes.sort, c.sort);
  put("order", changes.order, c.order);
  put("limit", changes.limit, c.limit);
  for (const [key, value] of Object.entries(changes.filters ?? {})) put(key, value, "");
  const resetsPage = changes.sort !== undefined || changes.order !== undefined || changes.limit !== undefined || changes.filters !== undefined;
  if (changes.page !== undefined) put("page", changes.page, 1);
  else if (resetsPage) next.delete(name(c, "page"));
  return next;
}

/** Параметры запроса к серверу: sort, order, limit, offset и непустые фильтры. */
export function apiParams(state) {
  const out = { sort: state.sort, order: state.order, limit: state.limit, offset: (state.page - 1) * state.limit };
  for (const [key, value] of Object.entries(state.filters)) if (value !== "") out[key] = value;
  return out;
}

/** Сортировка после щелчка по заголовку: тот же столбец — обратный порядок, другой — его порядок по умолчанию. */
export function nextSort(state, key, firstOrder = "asc") {
  if (state.sort === key) return { sort: key, order: state.order === "asc" ? "desc" : "asc" };
  return { sort: key, order: firstOrder };
}

/** Сведения о странице: номера показанных строк (с 1), текущая страница и число страниц. */
export function pageInfo(total, limit, page) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const from = total === 0 ? 0 : Math.min((page - 1) * limit + 1, total);
  const to = Math.min(page * limit, total);
  return { from, to, page, pages };
}

/**
 * Номера страниц для переключателя: первая, последняя и соседи текущей, пропуски — «…».
 * pageNumbers(6, 12) → [1, "…", 5, 6, 7, "…", 12].
 */
export function pageNumbers(page, pages, around = 1) {
  const shown = new Set([1, pages]);
  for (let p = page - around; p <= page + around; p++) if (p >= 1 && p <= pages) shown.add(p);
  const sorted = [...shown].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => {
    const gap = p - (sorted[i - 1] ?? p);
    // Пропуск ровно в одну страницу показываем самой страницей: «1 2 3», а не «1 … 3».
    if (gap === 2) out.push(p - 1);
    else if (gap > 2) out.push("…");
    out.push(p);
  });
  return out;
}
