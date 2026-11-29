import { adminApi } from "../../api/admin.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import DataTable, { SearchFilter, SelectFilter, TableFilters } from "../../components/DataTable.jsx";
import { Badge, UserLink } from "../../components/common.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { useTableQuery } from "../../hooks/useTableQuery.js";
import { DateTime } from "./DateTime.jsx";
import { useConfirmedAction } from "./useConfirmedAction.jsx";

const ROLE_OPTIONS = [
  { value: "player", label: "игроки" },
  { value: "admin", label: "администраторы" },
];
const BLOCKED_OPTIONS = [
  { value: "false", label: "активные" },
  { value: "true", label: "заблокированные" },
];

/** Пользователи: поиск и фильтры, блокировка и смена роли с подтверждением. */
export default function UsersTab() {
  const { user: me } = useAuth();
  const table = useTableQuery({ sort: "username", order: "asc", filters: ["q", "role", "blocked"] });
  const { data, loading, error, reload } = useRequest(() => adminApi.users(table.params), [table.key]);
  const { ask, dialog, status } = useConfirmedAction(reload);

  const askBlock = (u) =>
    ask(
      u.blocked
        ? { title: "Разблокировать пользователя?", text: `${u.username} снова сможет входить в систему и играть.`,
            action: "Разблокировать", run: () => adminApi.unblock(u.id), done: `${u.username} разблокирован` }
        : { title: "Заблокировать пользователя?", text: `${u.username} не сможет входить в систему, пока его не разблокируют.`,
            action: "Заблокировать", danger: true, run: () => adminApi.block(u.id), done: `${u.username} заблокирован` },
    );

  const askRole = (u) => {
    const toAdmin = u.role !== "admin";
    ask({
      title: toAdmin ? "Сделать администратором?" : "Сделать игроком?",
      text: toAdmin
        ? `${u.username} получит доступ к администрированию: блокировка пользователей, аннулирование партий, карты и турниры.`
        : `${u.username} потеряет доступ к администрированию.`,
      action: toAdmin ? "Сделать администратором" : "Сделать игроком",
      danger: toAdmin,
      run: () => adminApi.setRole(u.id, toAdmin ? "admin" : "player"),
      done: `${u.username}: роль изменена`,
    });
  };

  const columns = [
    {
      id: "username", title: "Имя", sort: "username",
      render: (u) => (
        <>
          <UserLink user={u} />
          {u.id === me?.id && <Badge kind="you">вы</Badge>}
        </>
      ),
    },
    { id: "email", title: "Адрес", sort: "email", className: "muted", render: (u) => u.email },
    {
      // Смена роли — рядом с самой ролью: так в строке остаётся одна кнопка действия и таблица не шире экрана.
      id: "role", title: "Роль", sort: "role",
      render: (u) => (
        <span className="adm-role">
          {u.role === "admin" ? <Badge kind="admin">администратор</Badge> : "игрок"}
          {u.id !== me?.id && (
            <button
              type="button"
              className="adm-link-btn"
              onClick={() => askRole(u)}
              title={u.role === "admin" ? "Сделать игроком" : "Сделать администратором"}
            >
              {u.role === "admin" ? "сделать игроком" : "сделать админом"}
            </button>
          )}
        </span>
      ),
    },
    { id: "rating", title: "Рейтинг", sort: "rating", firstOrder: "desc", align: "num", render: (u) => u.rating },
    { id: "games", title: "Партий", sort: "games", firstOrder: "desc", align: "num", render: (u) => u.games },
    { id: "last", title: "Последняя партия", sort: "last_game_at", firstOrder: "desc", render: (u) => <DateTime iso={u.last_game_at} /> },
    { id: "tournaments", title: "Турниров создано", align: "num", render: (u) => u.tournaments },
    {
      id: "blocked", title: "Статус", sort: "blocked",
      render: (u) => (u.blocked ? <Badge kind="cancelled">заблокирован</Badge> : <Badge kind="ok">активен</Badge>),
    },
    {
      id: "actions", title: "", className: "actions-cell",
      render: (u) =>
        u.id !== me?.id && (
          <button className={"btn btn--dark btn--sm" + (u.blocked ? "" : " btn--danger-text")} onClick={() => askBlock(u)}>
            {u.blocked ? "Разблокировать" : "Заблокировать"}
          </button>
        ),
    },
  ];

  return (
    <div>
      <TableFilters table={table}>
        <SearchFilter table={table} placeholder="Имя или адрес" />
        <SelectFilter table={table} name="role" label="Роль" options={ROLE_OPTIONS} />
        <SelectFilter table={table} name="blocked" label="Статус" options={BLOCKED_OPTIONS} />
      </TableFilters>
      {status}
      <DataTable
        table={table}
        columns={columns}
        data={data}
        loading={loading}
        error={error}
        rowClass={(u) => (u.blocked ? "adm-row--muted" : undefined)}
        empty="Никого не найдено."
      />
      {dialog}
    </div>
  );
}
