import { useState } from "react";
import { Link } from "react-router-dom";
import { adminApi } from "../../api/admin.js";
import { mapsApi } from "../../api/index.js";
import DataTable, { SearchFilter, SegmentFilter, SelectFilter, TableFilters } from "../../components/DataTable.jsx";
import MapThumb from "../../components/MapThumb.jsx";
import { Badge, UserLink } from "../../components/common.jsx";
import { IconPlus } from "../../components/icons.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { useTableQuery } from "../../hooks/useTableQuery.js";
import { formatTimeControl } from "../../game/format.js";
import AddMapDialog from "./AddMapDialog.jsx";
import { useConfirmedAction } from "./useConfirmedAction.jsx";

// Пустое значение kind — карты пула (так считает и сервер).
const KINDS = [
  { value: "", label: "Пул" },
  { value: "custom", label: "Собственные карты организаторов" },
  { value: "random", label: "Случайные" },
];
const ACTIVE_OPTIONS = [
  { value: "true", label: "активные" },
  { value: "false", label: "отключённые" },
];

const mapName = (m) => (m.kind === "random" ? <span className="muted">Случайная №{m.id}</span> : <b>{m.name}</b>);

/** Карты: пул (включение, отключение, добавление), собственные карты организаторов турниров и случайные карты. */
export default function MapsTab() {
  const table = useTableQuery({ sort: "size", order: "asc", filters: ["kind", "q", "size", "active"] });
  const { data, loading, error, reload } = useRequest(() => adminApi.maps(table.params), [table.key]);
  const sizes = useRequest(mapsApi.sizes, []);
  const { ask, dialog, status, showToast } = useConfirmedAction(reload);
  const [adding, setAdding] = useState(false);
  const kind = table.filters.kind || "pool";
  const isPool = kind === "pool";

  // В другом виде своя сортировка и свои фильтры («активна» — только у пула, поиска нет у случайных),
  // поэтому скрытые фильтры сбрасываются, чтобы не отбирать строки незаметно.
  const changeKind = (value) => table.update({ filters: { kind: value, active: "", q: "" }, sort: "size", order: "asc" });

  const askToggle = (m) =>
    ask(
      m.active
        ? { title: "Отключить карту?", text: `«${m.name}» не будет предлагаться при подборе соперника и при создании турниров.`,
            action: "Отключить", danger: true, run: () => adminApi.disableMap(m.id), done: `Карта «${m.name}» отключена` }
        : { title: "Включить карту?", text: `«${m.name}» снова станет доступна игрокам и организаторам турниров.`,
            action: "Включить", run: () => adminApi.enableMap(m.id), done: `Карта «${m.name}» включена` },
    );

  const sizeOptions = (sizes.data ?? []).map(({ size }) => ({ value: String(size), label: `${size}×${size}` }));

  const columns = [
    { id: "thumb", title: "Схема", className: "thumb-cell", render: (m) => <MapThumb layout={m.layout} /> },
    { id: "name", title: "Название", sort: kind === "random" ? undefined : "name", render: mapName },
    { id: "size", title: "Размер", sort: "size", align: "num", render: (m) => `${m.size}×${m.size}` },
    kind === "custom" && { id: "author", title: "Автор", sort: "author", render: (m) => <UserLink user={m.author} /> },
    { id: "time", title: "Контроль времени", className: "nowrap", render: (m) => formatTimeControl(m.initial_time, m.increment) },
    {
      id: "games", title: "Партий", sort: "games", firstOrder: "desc", align: "num",
      render: (m) => (m.games ? <Link to={`/admin?tab=games&map_id=${m.id}`} title="Партии на этой карте">{m.games}</Link> : 0),
    },
    { id: "tournaments", title: "В турнирах", sort: "tournaments", firstOrder: "desc", align: "num", render: (m) => m.tournaments },
    isPool && {
      id: "active", title: "Статус", sort: "active",
      render: (m) => (m.active ? <Badge kind="ok">активна</Badge> : <Badge kind="cancelled">отключена</Badge>),
    },
    isPool && {
      id: "actions", title: "", className: "actions-cell",
      render: (m) => (
        <button className={"btn btn--dark btn--sm" + (m.active ? " btn--danger-text" : "")} onClick={() => askToggle(m)}>
          {m.active ? "Отключить" : "Включить"}
        </button>
      ),
    },
  ].filter(Boolean);

  return (
    <div>
      <div className="adm-bar">
        <SegmentFilter table={table} name="kind" options={KINDS} label="Вид карт" onChange={changeKind} />
        {isPool && (
          <button className="btn btn--primary btn--sm" onClick={() => setAdding(true)}>
            <IconPlus /> Добавить карту пула
          </button>
        )}
      </div>
      <TableFilters table={table} keep={["kind"]}>
        {kind !== "random" && <SearchFilter table={table} placeholder={kind === "custom" ? "Название или автор" : "Название"} />}
        <SelectFilter table={table} name="size" label="Размер" options={sizeOptions} />
        {isPool && <SelectFilter table={table} name="active" label="Статус" options={ACTIVE_OPTIONS} />}
      </TableFilters>
      {status}
      <DataTable
        table={table}
        columns={columns}
        data={data}
        loading={loading}
        error={error}
        rowClass={(m) => (isPool && !m.active ? "adm-row--muted" : undefined)}
        empty={isPool ? "Карт не найдено." : kind === "custom" ? "Собственных карт нет." : "Случайных карт нет."}
      />
      {dialog}
      {adding && (
        <AddMapDialog
          onClose={() => setAdding(false)}
          onAdded={(m) => {
            setAdding(false);
            showToast(`Карта «${m.name}» добавлена в пул`);
            reload();
          }}
        />
      )}
    </div>
  );
}
