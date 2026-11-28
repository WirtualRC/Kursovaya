import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { apiParams, readTableState, updateTableParams } from "./tableQuery.js";

/**
 * Сортировка, страница и фильтры постраничной таблицы, сохранённые в строке адреса:
 * таблица переживает перезагрузку, а «Назад» возвращает предыдущий вид.
 * config — см. tableQuery.js ({prefix, sort, order, limit, filters}).
 *
 * Возвращает состояние ({sort, order, limit, page, filters}), параметры для сервера (params),
 * ключ для перезагрузки данных (key) и функции изменения. replace — не добавлять запись в историю
 * (так меняется строка поиска, чтобы «Назад» не перебирал буквы).
 *
 *   const table = useTableQuery({ sort: "id", filters: ["q", "status"] });
 *   const { data, loading, error } = useRequest(() => api.list(table.params), [table.key]);
 *   <DataTable table={table} columns={...} data={data} loading={loading} error={error} />
 */
export function useTableQuery(config) {
  const [searchParams, setSearchParams] = useSearchParams();
  // config обычно пишут литералом прямо в компоненте; сравниваем по содержимому.
  const configKey = JSON.stringify(config);
  const stableConfig = useMemo(() => JSON.parse(configKey), [configKey]);

  const state = useMemo(() => readTableState(searchParams, stableConfig), [searchParams, stableConfig]);
  const params = useMemo(() => apiParams(state), [state]);

  const update = useCallback(
    (changes, { replace = false } = {}) =>
      setSearchParams((prev) => updateTableParams(prev, changes, stableConfig), { replace }),
    [setSearchParams, stableConfig],
  );

  const setFilter = useCallback((name, value, options) => update({ filters: { [name]: value } }, options), [update]);
  // keep — фильтры, которые сброс не трогает (например, переключатель вида таблицы).
  const resetFilters = useCallback(
    (keep = []) => {
      const names = (stableConfig.filters ?? []).filter((f) => !keep.includes(f));
      update({ filters: Object.fromEntries(names.map((f) => [f, ""])) });
    },
    [update, stableConfig],
  );

  return {
    ...state,
    params,
    key: JSON.stringify(params),
    update,
    setFilter,
    resetFilters,
    setSort: (sort, order) => update({ sort, order }),
    setPage: (page, options) => update({ page }, options),
    setLimit: (limit) => update({ limit }),
  };
}
