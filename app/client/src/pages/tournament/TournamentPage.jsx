import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { tournamentsApi } from "../../api/index.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { loginPath } from "../../auth/guards.jsx";
import MapThumb from "../../components/MapThumb.jsx";
import { Confirm } from "../../components/Modal.jsx";
import { Badge, ErrorBox, Loader, UserLink } from "../../components/common.jsx";
import { PieceIcon } from "../../components/icons.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { formatDateTime, formatPoints, formatTimeControl } from "../../game/format.js";
import { GAME_STATUS, TOURNAMENT_STATUS, isGameLive, mapLabel, mapTitle, resultScore } from "../../game/labels.js";
import "../../styles/maps.css";

const POLL_MS = 10000;

/** Ссылка на партию тура: своя незавершённая в начавшемся туре — «К своей партии»,
 *  завершённая — запись, идущая чужая — наблюдение. */
function GameLink({ game, userId, started }) {
  const mine = game.blue.id === userId || game.red.id === userId;
  if (isGameLive(game.status) && started)
    return mine ? (
      <Link className="btn btn--primary btn--sm" to={`/game/${game.id}`}>
        К своей партии
      </Link>
    ) : game.status === "in_progress" ? (
      <Link to={`/game/${game.id}`}>смотреть</Link>
    ) : null;
  if (game.status === "finished") return <Link to={`/games/${game.id}`}>запись</Link>;
  return null;
}

function Rounds({ rounds, userId }) {
  if (!rounds.length) return <p className="muted">Расписание появится после начала турнира.</p>;
  return (
    <div className="rounds">
      {rounds.map((r) => (
        <div key={r.number} className="card round">
          <div className="round__head">
            <b>Тур {r.number}</b>
            <span className="muted">{r.starts_at ? formatDateTime(r.starts_at) : "не начался"}</span>
          </div>
          <table className="table table--compact">
            <tbody>
              {r.games.map((g) => (
                <tr key={g.id} className={g.blue.id === userId || g.red.id === userId ? "row--me" : undefined}>
                  <td>
                    <PieceIcon color="blue" /> <UserLink user={g.blue} />
                  </td>
                  <td className="num nowrap">
                    {g.result ? <b>{resultScore(g.result)}</b> : <span className="muted">{GAME_STATUS[g.status]}</span>}
                  </td>
                  <td>
                    <PieceIcon color="red" /> <UserLink user={g.red} />
                  </td>
                  <td className="muted">
                    {g.status === "not_played" ? "неявка" : g.map ? mapLabel(g.map) : ""}
                  </td>
                  <td className="actions-cell">
                    <GameLink game={g} userId={userId} started={!!r.starts_at} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.bye && (
            <div className="round__bye muted">
              Свободен от игры: <UserLink user={r.bye} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Standings({ rows, userId }) {
  if (!rows.length) return <p className="muted">Таблица появится после начала турнира.</p>;
  return (
    <table className="table">
      <thead>
        <tr>
          <th className="num">Место</th>
          <th>Участник</th>
          <th className="num">Очки</th>
          <th className="num" title="Коэффициент Бергера: сумма очков побеждённых соперников и половина очков тех, с кем сыграна ничья">
            Бергер
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id} className={s.id === userId ? "row--me" : undefined}>
            <td className="num">{s.place ?? "—"}</td>
            <td>
              <UserLink user={s} />
            </td>
            <td className="num">
              <b>{formatPoints(s.points)}</b>
            </td>
            <td className="num">{formatPoints(s.berger)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Кнопки участника и организатора (права — из can_edit / can_cancel); гостю — приглашение войти. */
function Actions({ t, guest, busy, onRegister, onUnregister, onCancel }) {
  const full = t.participants.length >= t.max_players;
  return (
    <div className="tournament__actions">
      {t.status === "registration" &&
        (guest ? (
          <Link className="btn btn--primary" to={loginPath(`/tournaments/${t.id}`)}>
            Войдите, чтобы зарегистрироваться
          </Link>
        ) : t.is_registered ? (
          <button className="btn btn--dark" onClick={onUnregister} disabled={busy}>
            Отменить регистрацию
          </button>
        ) : (
          <button className="btn btn--primary" onClick={onRegister} disabled={busy || full} title={full ? "Мест нет" : undefined}>
            Зарегистрироваться
          </button>
        ))}
      {t.can_edit && (
        <Link className="btn btn--dark" to={`/tournaments/${t.id}/edit`}>
          Изменить
        </Link>
      )}
      {t.can_cancel && (
        <button className="btn btn--ghost btn--danger-text" onClick={onCancel} disabled={busy}>
          Отменить турнир
        </button>
      )}
    </div>
  );
}

/** /tournaments/:id — страница турнира. Пока турнир идёт, данные обновляются раз в 10 секунд. */
export default function TournamentPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [polling, setPolling] = useState(false);
  const req = useRequest(
    async () => {
      const t = await tournamentsApi.get(id);
      setPolling(t.status === "in_progress");
      return t;
    },
    [id],
    { pollMs: polling ? POLL_MS : 0 },
  );
  const t = req.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const run = async (action) => {
    setBusy(true);
    setError(null);
    try {
      await action(id);
      await req.reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Loader loading={req.loading && !t} error={!t && req.error} notFound="Турнир не найден">
      {t && (
        <div className="page">
          <div className="page__head">
            <div>
              <h1>
                {t.name} <Badge kind={t.status}>{TOURNAMENT_STATUS[t.status] ?? t.status}</Badge>
              </h1>
              <p className="muted">
                Организатор <UserLink user={t.organizer} /> · начало {formatDateTime(t.starts_at)} · участников {t.participants.length} из{" "}
                {t.max_players} (минимум {t.min_players})
              </p>
            </div>
            <Actions
              t={t}
              guest={!user}
              busy={busy}
              onRegister={() => run(tournamentsApi.register)}
              onUnregister={() => run(tournamentsApi.unregister)}
              onCancel={() => setConfirmCancel(true)}
            />
          </div>
          {error && <ErrorBox>{error}</ErrorBox>}
          {t.description && <p className="description">{t.description}</p>}

          <section className="section">
            <h2>Набор карт</h2>
            <div className="map-grid map-grid--small">
              {t.maps.map((m) => (
                <div key={m.id} className="map-card map-card--static">
                  <MapThumb layout={m.layout} />
                  <span className="map-card__name">{mapTitle(m)}</span>
                  <span className="map-card__meta">
                    {m.size}×{m.size} · {formatTimeControl(m.initial_time, m.increment)}
                  </span>
                  {m.kind === "custom" && <Badge kind="custom">карта организатора</Badge>}
                </div>
              ))}
              {t.random_map_size && (
                <div className="map-card map-card--static map-card--random">
                  <span className="map-card__name">Случайная карта</span>
                  <span className="map-card__meta">
                    {t.random_map_size}×{t.random_map_size}
                  </span>
                </div>
              )}
            </div>
          </section>

          <div className="tournament-grid">
            <section className="section">
              <h2>Расписание</h2>
              <Rounds rounds={t.rounds} userId={user?.id} />
            </section>
            <aside>
              <section className="section">
                <h2>Турнирная таблица</h2>
                <Standings rows={t.standings} userId={user?.id} />
              </section>
              <section className="section">
                <h2>Участники</h2>
                {t.participants.length ? (
                  <ol className="participants">
                    {t.participants.map((p) => (
                      <li key={p.id} className={p.id === user?.id ? "row--me" : undefined}>
                        <UserLink user={p} /> <span className="muted">({p.rating})</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="muted">Пока никто не зарегистрировался.</p>
                )}
              </section>
            </aside>
          </div>

          {confirmCancel && (
            <Confirm
              title="Отменить турнир?"
              text="Турнир получит статус «Отменён». Это действие нельзя отменить."
              action="Отменить турнир"
              danger
              busy={busy}
              onCancel={() => setConfirmCancel(false)}
              onOk={async () => {
                await run(tournamentsApi.cancel);
                setConfirmCancel(false);
              }}
            />
          )}
        </div>
      )}
    </Loader>
  );
}
