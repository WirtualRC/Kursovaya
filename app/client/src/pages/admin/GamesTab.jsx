import { useState } from "react";
import { Link } from "react-router-dom";
import { adminApi } from "../../api/admin.js";
import { mapsApi } from "../../api/index.js";
import DataTable, { DateRangeFilter, FilterChip, SearchFilter, SelectFilter, TableFilters } from "../../components/DataTable.jsx";
import { Badge, PlayerTag } from "../../components/common.jsx";
import { IconEye } from "../../components/icons.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { useTableQuery } from "../../hooks/useTableQuery.js";
import { useToast } from "../../hooks/useToast.js";
import { COLOR_GEN, GAME_STATUS, REASON, isGameLive, mapLabel, mapTitle, reasonText } from "../../game/labels.js";
import AnnulDialog from "./AnnulDialog.jsx";
import { DateTime } from "./DateTime.jsx";

const toOptions = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const STATUS_OPTIONS = toOptions(GAME_STATUS);
const REASON_OPTIONS = toOptions(REASON);
const KIND_OPTIONS = [
  { value: "ordinary", label: "обычные" },
  { value: "tournament", label: "турнирные" },
];

/** Итог по полю result таблицы партий ("blue" | "red" | "draw"). */
const outcomeText = (result) => (result === "draw" ? "ничья" : result ? `победа ${COLOR_GEN[result]}` : "");

/** Ячейка «Итог»: у завершённой — кто победил, у остальных — статус; у аннулированной — пометка и причина. */
function Outcome({ game }) {
  if (game.status === "annulled")
    return (
      <div className="adm-annulled">
        <Badge kind="cancelled">аннулирована</Badge>
        {game.result && <s className="muted"> {outcomeText(game.result)}</s>}
        <div className="adm-annulled__reason" title={game.annul_reason}>
          {game.annul_reason}
        </div>
      </div>
    );
  if (game.status === "finished") return <span className={`adm-outcome adm-outcome--${game.result}`}>{outcomeText(game.result)}</span>;
  if (game.status === "not_played")
    return (
      <>
        <Badge>не состоялась</Badge> <span className="muted">{outcomeText(game.result)}</span>
      </>
    );
  return <Badge kind="in_progress">{GAME_STATUS[game.status] ?? game.status}</Badge>;
}

/** Партии: фильтры, просмотр записи и аннулирование с пересчётом рейтинга. */
export default function GamesTab() {
  const table = useTableQuery({
    sort: "id",
    filters: ["q", "status", "reason", "kind", "size", "from", "to", "tournament_id", "map_id"],
  });
  const { data, loading, error, reload } = useRequest(() => adminApi.games(table.params), [table.key]);
  const sizes = useRequest(mapsApi.sizes, []);
  const [annulling, setAnnulling] = useState(null);
  const [toast, showToast] = useToast();

  const sizeOptions = (sizes.data ?? []).map(({ size }) => ({ value: String(size), label: `${size}×${size}` }));
  const first = data?.items[0];

  const columns = [
    { id: "id", title: "№", sort: "id", firstOrder: "desc", align: "num", render: (g) => g.id },
    { id: "blue", title: "Синие", sort: "blue", render: (g) => <PlayerTag color="blue" user={g.blue} rating={false} /> },
    { id: "red", title: "Красные", sort: "red", render: (g) => <PlayerTag color="red" user={g.red} rating={false} /> },
    {
      id: "outcome", title: "Итог и причина", sort: "status",
      render: (g) => (
        <>
          <Outcome game={g} />
          {g.end_reason && <div className="adm-sub">{reasonText(g.end_reason)}</div>}
        </>
      ),
    },
    {
      id: "map", title: "Карта", sort: "map",
      render: (g) =>
        g.map ? (
          <>
            {mapTitle(g.map)}
            <div className="adm-sub">{g.map.size}×{g.map.size}</div>
          </>
        ) : (
          <span className="muted">—</span>
        ),
    },
    {
      id: "tournament", title: "Турнир",
      render: (g) =>
        g.tournament ? (
          <>
            <Link to={`/tournaments/${g.tournament.id}`}>{g.tournament.name}</Link>
            <div className="adm-sub">тур {g.tournament.round}</div>
          </>
        ) : (
          <span className="muted">—</span>
        ),
    },
    { id: "actions_count", title: "Действий", sort: "actions", firstOrder: "desc", align: "num", render: (g) => g.actions },
    { id: "started", title: "Начало", sort: "started_at", firstOrder: "desc", render: (g) => <DateTime iso={g.started_at} /> },
    { id: "finished", title: "Окончание", sort: "finished_at", firstOrder: "desc", render: (g) => <DateTime iso={g.finished_at} /> },
    {
      id: "actions", title: "", className: "actions-cell",
      render: (g) => (
        <div className="adm-actions">
          <Link
            className="btn btn--dark btn--sm adm-icon-btn"
            to={isGameLive(g.status) ? `/game/${g.id}` : `/games/${g.id}`}
            title={isGameLive(g.status) ? "Смотреть партию" : "Открыть запись партии"}
            aria-label={isGameLive(g.status) ? "Смотреть партию" : "Открыть запись партии"}
          >
            <IconEye />
          </Link>
          {(g.status === "finished" || g.status === "not_played") && (
            <button className="btn btn--dark btn--sm btn--danger-text" onClick={() => setAnnulling(g)}>
              Аннулировать
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <TableFilters table={table}>
        <SearchFilter table={table} placeholder="Имя игрока" />
        <SelectFilter table={table} name="status" label="Статус" options={STATUS_OPTIONS} />
        <SelectFilter table={table} name="reason" label="Причина" options={REASON_OPTIONS} />
        <SelectFilter table={table} name="kind" label="Вид" options={KIND_OPTIONS} />
        <SelectFilter table={table} name="size" label="Поле" options={sizeOptions} />
        <DateRangeFilter table={table} label="Даты" />
        <FilterChip table={table} name="tournament_id">
          Турнир: {first?.tournament?.name ?? `№${table.filters.tournament_id}`}
        </FilterChip>
        <FilterChip table={table} name="map_id">
          Карта: {first?.map ? mapLabel(first.map) : `№${table.filters.map_id}`}
        </FilterChip>
      </TableFilters>
      {toast && (
        <div className="ok-box adm-toast" key={toast.id} role="status">
          {toast.text}
        </div>
      )}
      <DataTable
        table={table}
        columns={columns}
        data={data}
        loading={loading}
        error={error}
        rowClass={(g) => (g.status === "annulled" ? "adm-row--annulled" : undefined)}
        empty="Партий не найдено."
      />
      {annulling && (
        <AnnulDialog
          game={annulling}
          onClose={() => setAnnulling(null)}
          onDone={() => {
            showToast(`Партия №${annulling.id} аннулирована, рейтинги пересчитаны`);
            setAnnulling(null);
            reload();
          }}
        />
      )}
    </div>
  );
}
