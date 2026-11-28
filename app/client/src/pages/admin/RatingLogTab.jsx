import { Link } from "react-router-dom";
import { adminApi } from "../../api/admin.js";
import DataTable, { CheckFilter, SearchFilter, TableFilters } from "../../components/DataTable.jsx";
import { Badge, Delta, UserLink } from "../../components/common.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { useTableQuery } from "../../hooks/useTableQuery.js";
import { formatDateTime, formatDelta } from "../../game/format.js";

/**
 * Журнал изменений рейтинга: по строке на игрока в каждой рейтинговой партии.
 * После аннулирования сервер пересчитывает строки всех последующих партий — это видно здесь.
 */
export default function RatingLogTab() {
  const table = useTableQuery({ sort: "at", filters: ["q", "annulled"] });
  const { data, loading, error } = useRequest(() => adminApi.ratingChanges(table.params), [table.key]);

  const columns = [
    { id: "at", title: "Дата", sort: "at", firstOrder: "desc", className: "nowrap", render: (r) => formatDateTime(r.at) },
    { id: "user", title: "Игрок", sort: "user", render: (r) => <UserLink user={r.user} /> },
    { id: "opponent", title: "Соперник", render: (r) => <UserLink user={r.opponent} /> },
    {
      id: "game", title: "Партия", sort: "game_id", firstOrder: "desc", align: "num",
      render: (r) => <Link to={`/games/${r.game_id}`}>№{r.game_id}</Link>,
    },
    {
      id: "rating", title: "Было → стало", sort: "rating_after", firstOrder: "desc", align: "num", className: "nowrap",
      render: (r) => (
        <>
          <span className="muted">{r.rating_before} →</span> {r.rating_after}
        </>
      ),
    },
    {
      id: "delta", title: "Изменение", sort: "delta", firstOrder: "desc", align: "num",
      render: (r) => (r.annulled ? <s className="muted">{formatDelta(r.rating_before, r.rating_after)}</s> : <Delta before={r.rating_before} after={r.rating_after} />),
    },
    { id: "mark", title: "", render: (r) => r.annulled && <Badge kind="cancelled">аннулирована</Badge> },
  ];

  return (
    <div>
      <TableFilters table={table}>
        <SearchFilter table={table} placeholder="Имя игрока" />
        <CheckFilter table={table} name="annulled" label="Только аннулированные партии" />
      </TableFilters>
      <DataTable
        table={table}
        columns={columns}
        data={data}
        loading={loading}
        error={error}
        rowKey={(r) => `${r.game_id}:${r.user.id}`}
        rowClass={(r) => (r.annulled ? "adm-row--annulled" : undefined)}
        empty="Записей не найдено."
      />
    </div>
  );
}
