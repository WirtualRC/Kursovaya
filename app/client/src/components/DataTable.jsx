// Постраничная таблица с сортировкой на сервере, фильтрами и переключателем страниц.
// Состояние (сортировка, страница, фильтры) хранит useTableQuery в строке адреса,
// данные загружает вызывающий компонент (обычно useRequest) — так таблица годится для любого списка
// с ответом сервера {items, total}.
import { useEffect, useState } from "react";
import { ErrorBox } from "./common.jsx";
import { IconClose } from "./icons.jsx";
import { PAGE_SIZES, nextSort, pageInfo, pageNumbers } from "../hooks/tableQuery.js";
import "../styles/admin.css";

const SEARCH_DELAY_MS = 300;

/**
 * columns — [{id, title, render(row), sort?, firstOrder?, align?, className?}]:
 *   sort — имя поля сортировки на сервере (без него заголовок не нажимается);
 *   firstOrder — порядок при первом щелчке ("asc" по умолчанию, для чисел и дат удобнее "desc");
 *   align — "num" (по правому краю, моноширинные цифры) или "center".
 * table — результат useTableQuery; data — ответ сервера {items, total} или null.
 */
export default function DataTable({ table, columns, data, loading, error, rowKey = (row) => row.id, rowClass, empty = "Ничего не найдено." }) {
  const pages = data ? pageInfo(data.total, table.limit, table.page).pages : 1;

  // Страница за концом списка (строк стало меньше после фильтра или действия) — переходим на последнюю.
  const overflow = data && data.items.length === 0 && data.total > 0 && table.page > pages;
  useEffect(() => {
    if (overflow) table.setPage(pages, { replace: true });
  }, [overflow, pages, table]);

  if (error && !data) return <ErrorBox error={error} />;
  if (!data) return <div className="loading">Загрузка…</div>;

  return (
    <div className={"dt" + (loading ? " dt--loading" : "")} aria-busy={loading || undefined}>
      {error && <ErrorBox error={error} />}
      {data.items.length === 0 ? (
        <div className="empty card">{empty}</div>
      ) : (
        <div className="dt__scroll">
          <table className="table dt__table">
            <thead>
              <tr>
                {columns.map((col) => (
                  <HeaderCell key={col.id} col={col} table={table} />
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={rowKey(row)} className={rowClass?.(row)}>
                  {columns.map((col) => (
                    <td key={col.id} className={cellClass(col)}>
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.total > 0 && <Pagination table={table} total={data.total} />}
    </div>
  );
}

const cellClass = (col) => [col.align, col.className].filter(Boolean).join(" ") || undefined;

/** Заголовок столбца; у сортируемого — кнопка со стрелкой направления. */
function HeaderCell({ col, table }) {
  if (!col.sort) return <th className={cellClass(col)}>{col.title}</th>;
  const active = table.sort === col.sort;
  const ariaSort = active ? (table.order === "asc" ? "ascending" : "descending") : "none";
  const click = () => {
    const { sort, order } = nextSort(table, col.sort, col.firstOrder);
    table.setSort(sort, order);
  };
  return (
    <th className={cellClass(col)} aria-sort={ariaSort}>
      <button type="button" className={"dt__sort" + (active ? " dt__sort--on" : "")} onClick={click} title="Сортировать">
        {col.title}
        <span className="dt__arrow" aria-hidden>
          {active ? (table.order === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  );
}

/** Низ таблицы: сколько строк показано, размер страницы и номера страниц. */
function Pagination({ table, total }) {
  const { from, to, page, pages } = pageInfo(total, table.limit, table.page);
  return (
    <div className="dt__footer">
      <span className="muted">
        Показано {from}–{to} из {total}
      </span>
      <label className="dt__size">
        <span className="muted">По</span>
        <select className="input input--sm" value={table.limit} onChange={(e) => table.setLimit(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span className="muted">строк</span>
      </label>
      {pages > 1 && (
        <nav className="dt__pages" aria-label="Страницы">
          <button type="button" className="btn btn--dark btn--sm" disabled={page <= 1} onClick={() => table.setPage(page - 1)}>
            Назад
          </button>
          {pageNumbers(page, pages).map((p, i) =>
            p === "…" ? (
              <span key={`gap${i}`} className="dt__gap">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                className={"dt__page" + (p === page ? " dt__page--on" : "")}
                aria-current={p === page ? "page" : undefined}
                onClick={() => table.setPage(p)}
              >
                {p}
              </button>
            ),
          )}
          <button type="button" className="btn btn--dark btn--sm" disabled={page >= pages} onClick={() => table.setPage(page + 1)}>
            Вперёд
          </button>
        </nav>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- фильтры

/**
 * Панель фильтров над таблицей. Кнопка «Сбросить» появляется, когда задан хотя бы один фильтр
 * (кроме перечисленных в keep — например, переключателя вида).
 */
export function TableFilters({ table, keep = [], children }) {
  const active = Object.entries(table.filters).some(([name, value]) => value !== "" && !keep.includes(name));
  return (
    <div className="dt-filters">
      {children}
      {active && (
        <button type="button" className="btn btn--ghost btn--sm dt-filters__reset" onClick={() => table.resetFilters(keep)}>
          <IconClose /> Сбросить
        </button>
      )}
    </div>
  );
}

/** Поиск: запрос уходит, когда пользователь перестал печатать; строка не засоряет историю браузера. */
export function SearchFilter({ table, name = "q", placeholder = "Поиск" }) {
  const value = table.filters[name];
  const [text, setText] = useState(value);
  const { setFilter } = table;

  // Значение в адресе поменялось снаружи («Назад», «Сбросить») — показываем его.
  useEffect(() => setText((t) => (t.trim() === value ? t : value)), [value]);

  useEffect(() => {
    const trimmed = text.trim();
    if (trimmed === value) return undefined;
    const timer = setTimeout(() => setFilter(name, trimmed, { replace: true }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, value, name, setFilter]);

  return (
    <input
      className="input input--sm dt-filters__search"
      type="search"
      placeholder={placeholder}
      aria-label={placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
    />
  );
}

/** Выпадающий список; пустое значение — «все». options — [{value, label}]. */
export function SelectFilter({ table, name, label, options, all = "все" }) {
  return (
    <label className="dt-filters__field">
      <span>{label}</span>
      <select className="input input--sm" value={table.filters[name]} onChange={(e) => table.setFilter(name, e.target.value)}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Период из двух дат (YYYY-MM-DD): from и to — имена фильтров начала и конца. */
export function DateRangeFilter({ table, from = "from", to = "to", label = "Период" }) {
  const input = (name, title) => (
    <input
      className="input input--sm"
      type="date"
      aria-label={`${label}: ${title}`}
      value={table.filters[name]}
      onChange={(e) => table.setFilter(name, e.target.value)}
    />
  );
  return (
    <div className="dt-filters__field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="dt-filters__range">
        {input(from, "с")}
        <span className="muted">—</span>
        {input(to, "по")}
      </div>
    </div>
  );
}

/** Флажок: отмечен — фильтр равен value, снят — не задан. */
export function CheckFilter({ table, name, label, value = "true" }) {
  return (
    <label className="dt-filters__check">
      <input type="checkbox" checked={table.filters[name] === value} onChange={(e) => table.setFilter(name, e.target.checked ? value : "")} />
      {label}
    </label>
  );
}

/**
 * Переключатель вида таблицы (кнопки в ряд); первый вариант обычно с пустым значением — вид по умолчанию.
 * onChange — своя обработка выбора (например, заодно сбросить фильтры, которых в другом виде нет).
 */
export function SegmentFilter({ table, name, options, label, onChange }) {
  const value = table.filters[name];
  const select = onChange ?? ((v) => table.setFilter(name, v));
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          className={"segmented__item" + (value === o.value ? " segmented__item--on" : "")}
          onClick={() => select(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Фильтр без своего поля (пришёл по ссылке, например «партии турнира»): метка с крестиком. */
export function FilterChip({ table, name, children }) {
  if (!table.filters[name]) return null;
  return (
    <span className="chip">
      {children}
      <button type="button" className="chip__close" onClick={() => table.setFilter(name, "")} aria-label="Убрать фильтр">
        <IconClose />
      </button>
    </span>
  );
}
