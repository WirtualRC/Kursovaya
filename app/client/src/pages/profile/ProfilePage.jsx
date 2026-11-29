import { Link, useParams } from "react-router-dom";
import { usersApi } from "../../api/index.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Badge, Loader, Stat } from "../../components/common.jsx";
import RatingChart from "../../components/RatingChart.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { formatDate, formatPoints } from "../../game/format.js";
import { TOURNAMENT_STATUS } from "../../game/labels.js";
import AccountForm from "./AccountForm.jsx";
import GameHistory from "./GameHistory.jsx";
import ChallengeButton from "../../challenges/ChallengeButton.jsx";

function Tournaments({ items }) {
  if (!items.length) return <p className="muted">Не участвовал в турнирах.</p>;
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Турнир</th>
          <th>Статус</th>
          <th>Начало</th>
          <th className="num">Очки</th>
          <th className="num">Место</th>
        </tr>
      </thead>
      <tbody>
        {items.map((t) => (
          <tr key={t.id}>
            <td>
              <Link to={`/tournaments/${t.id}`}>{t.name}</Link>
            </td>
            <td>
              <Badge kind={t.status}>{TOURNAMENT_STATUS[t.status] ?? t.status}</Badge>
            </td>
            <td className="muted">{formatDate(t.starts_at)}</td>
            <td className="num">{t.points != null ? formatPoints(t.points) : "—"}</td>
            <td className="num">{t.place ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** /users/:username — профиль игрока. */
export default function ProfilePage() {
  const { username } = useParams();
  const { user } = useAuth();
  const { data: p, loading, error } = useRequest(() => usersApi.profile(username), [username]);
  const own = user && p && user.id === p.id;

  return (
    <Loader loading={loading} error={error} notFound="Пользователь не найден">
      {p && (
        <div className="page">
          <div className="profile-head">
            <div className="avatar avatar--lg">{p.username[0].toUpperCase()}</div>
            <div>
              <h1>
                {p.username} {p.role === "admin" && <Badge kind="admin">администратор</Badge>}{" "}
                {p.blocked && <Badge kind="cancelled">заблокирован</Badge>}
              </h1>
              <div className="muted">
                Рейтинг <b className="text">{p.rating}</b>
                {p.place != null && <> · место в рейтинге: {p.place}</>}
                {own && p.email && <> · {p.email}</>}
              </div>
            </div>
            <ChallengeButton player={p} />
          </div>

          <div className="profile-grid">
            <section className="card">
              <h2>Рейтинг</h2>
              <RatingChart points={p.rating_history} />
            </section>
            <section className="card">
              <h2>Статистика</h2>
              <div className="stats">
                <Stat label="партий" value={p.stats.games} />
                <Stat label="побед" value={p.stats.wins} />
                <Stat label="поражений" value={p.stats.losses} />
                <Stat label="ничьих" value={p.stats.draws} />
              </div>
            </section>
          </div>

          <section className="section">
            <h2>История партий</h2>
            <GameHistory username={p.username} />
          </section>

          <section className="section">
            <h2>Турниры</h2>
            <Tournaments items={p.tournaments} />
          </section>

          {own && (
            <section className="section section--narrow">
              <AccountForm email={user.email} />
            </section>
          )}
        </div>
      )}
    </Loader>
  );
}
