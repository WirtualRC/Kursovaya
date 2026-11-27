import { Link } from "react-router-dom";
import { Badge, UserLink } from "../../components/common.jsx";
import { formatDateTime } from "../../game/format.js";
import { TOURNAMENT_STATUS } from "../../game/labels.js";

/** Список турниров: название, организатор, время начала, статус, участники. Общий для «Турниров» и администрирования. */
export default function TournamentTable({ items, renderActions }) {
  if (!items.length) return <div className="empty card">Турниров нет.</div>;
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Название</th>
          <th>Организатор</th>
          <th>Начало</th>
          <th>Статус</th>
          <th className="num">Участники</th>
          {renderActions && <th />}
        </tr>
      </thead>
      <tbody>
        {items.map((t) => (
          <tr key={t.id}>
            <td>
              <Link to={`/tournaments/${t.id}`}>
                <b>{t.name}</b>
              </Link>
            </td>
            <td>
              <UserLink user={t.organizer} />
            </td>
            <td className="nowrap">{formatDateTime(t.starts_at)}</td>
            <td>
              <Badge kind={t.status}>{TOURNAMENT_STATUS[t.status] ?? t.status}</Badge>
            </td>
            <td className="num nowrap">
              {t.players} / {t.max_players}
              <span className="muted"> (мин. {t.min_players})</span>
            </td>
            {renderActions && <td className="actions-cell">{renderActions(t)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
