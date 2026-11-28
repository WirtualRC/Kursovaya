import { Link } from "react-router-dom";
import { adminApi } from "../../api/admin.js";
import DataTable, { SearchFilter, SelectFilter, TableFilters } from "../../components/DataTable.jsx";
import { Badge, UserLink } from "../../components/common.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { useTableQuery } from "../../hooks/useTableQuery.js";
import { formatDateTime } from "../../game/format.js";
import { TOURNAMENT_STATUS } from "../../game/labels.js";
import { useConfirmedAction } from "./useConfirmedAction.jsx";

const STATUS_OPTIONS = Object.entries(TOURNAMENT_STATUS).map(([value, label]) => ({ value, label }));
const cancellable = (t) => t.status === "registration" || t.status === "in_progress";

/** Турниры: поиск, фильтр по статусу, отмена незавершённых. */
export default function TournamentsTab() {
  const table = useTableQuery({ sort: "starts_at", filters: ["q", "status"] });
  const { data, loading, error, reload } = useRequest(() => adminApi.tournaments(table.params), [table.key]);
  const { ask, dialog, status } = useConfirmedAction(reload);

  const askCancel = (t) =>
    ask({
      title: "Отменить турнир?",
      text:
        t.status === "in_progress"
          ? `Турнир «${t.name}» уже идёт. Он получит статус «отменён», новые туры не начнутся. Это действие нельзя отменить.`
          : `Турнир «${t.name}» получит статус «отменён», регистрация закроется. Это действие нельзя отменить.`,
      action: "Отменить турнир",
      danger: true,
      run: () => adminApi.cancelTournament(t.id),
      done: `Турнир «${t.name}» отменён`,
    });

  const columns = [
    {
      id: "name", title: "Название", sort: "name",
      render: (t) => (
        <Link to={`/tournaments/${t.id}`}>
          <b>{t.name}</b>
        </Link>
      ),
    },
    { id: "organizer", title: "Организатор", sort: "organizer", render: (t) => <UserLink user={t.organizer} /> },
    { id: "starts", title: "Начало", sort: "starts_at", firstOrder: "desc", className: "nowrap", render: (t) => formatDateTime(t.starts_at) },
    { id: "status", title: "Статус", sort: "status", render: (t) => <Badge kind={t.status}>{TOURNAMENT_STATUS[t.status] ?? t.status}</Badge> },
    {
      id: "players", title: "Участники", sort: "players", firstOrder: "desc", align: "num", className: "nowrap",
      render: (t) => (
        <>
          {t.players} / {t.max_players}
          <span className="muted"> (мин. {t.min_players})</span>
        </>
      ),
    },
    {
      id: "games", title: "Партий", align: "num",
      render: (t) => (t.games ? <Link to={`/admin?tab=games&tournament_id=${t.id}`} title="Партии турнира">{t.games}</Link> : 0),
    },
    {
      id: "actions", title: "", className: "actions-cell",
      render: (t) =>
        cancellable(t) && (
          <button className="btn btn--dark btn--sm btn--danger-text" onClick={() => askCancel(t)}>
            Отменить
          </button>
        ),
    },
  ];

  return (
    <div>
      <TableFilters table={table}>
        <SearchFilter table={table} placeholder="Название или организатор" />
        <SelectFilter table={table} name="status" label="Статус" options={STATUS_OPTIONS} />
      </TableFilters>
      {status}
      <DataTable
        table={table}
        columns={columns}
        data={data}
        loading={loading}
        error={error}
        rowClass={(t) => (t.status === "cancelled" ? "adm-row--muted" : undefined)}
        empty="Турниров не найдено."
      />
      {dialog}
    </div>
  );
}
