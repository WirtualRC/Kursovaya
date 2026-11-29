import { Link, useNavigate } from "react-router-dom";
import { usersApi } from "../../api/index.js";
import { Badge, Delta, ErrorBox, Pager, UserLink } from "../../components/common.jsx";
import { PieceIcon } from "../../components/icons.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { useOffset } from "../../hooks/useOffset.js";
import { formatDateTime } from "../../game/format.js";
import { OUTCOME, mapLabel, reasonText } from "../../game/labels.js";

const LIMIT = 20;

/** История партий игрока постранично; строка открывает запись партии. */
export default function GameHistory({ username }) {
  const [offset, setOffset] = useOffset("games");
  const { data, loading, error } = useRequest(() => usersApi.games(username, LIMIT, offset), [username, offset]);
  const navigate = useNavigate();

  if (error) return <ErrorBox error={error} />;
  if (loading && !data) return <div className="loading">Загрузка…</div>;
  if (!data?.items.length) return <p className="muted">Сыгранных партий пока нет.</p>;

  return (
    <>
      <table className="table table--click">
        <thead>
          <tr>
            <th>Соперник</th>
            <th>Цвет</th>
            <th>Итог</th>
            <th>Причина</th>
            <th>Карта</th>
            <th className="num">Рейтинг</th>
            <th>Дата</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((g) => (
            <tr key={g.id} onClick={(e) => !e.target.closest("a") && navigate(`/games/${g.id}`)}>
              <td>
                <UserLink user={g.opponent} /> <span className="muted">({g.opponent.rating})</span>
              </td>
              <td>
                <PieceIcon color={g.color} />
              </td>
              <td>
                <span className={`outcome outcome--${g.outcome}`}>{OUTCOME[g.outcome]}</span>
              </td>
              <td className="muted">
                {reasonText(g.reason)}
                {g.tournament && (
                  <>
                    {" · "}
                    <Link to={`/tournaments/${g.tournament.id}`}>{g.tournament.name}</Link>
                  </>
                )}
              </td>
              <td>{mapLabel(g.map)}</td>
              <td className="num">
                {g.annulled ? (
                  <span title={g.annul_reason ? `Аннулирована: ${g.annul_reason}` : "Аннулирована администратором"}>
                    <Badge kind="cancelled">аннулирована</Badge>
                  </span>
                ) : (
                  <Delta before={g.rating_before} after={g.rating_after} />
                )}
              </td>
              <td className="muted nowrap">
                <Link to={`/games/${g.id}`}>{formatDateTime(g.finished_at)}</Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager total={data.total} limit={LIMIT} offset={offset} onChange={setOffset} />
    </>
  );
}
