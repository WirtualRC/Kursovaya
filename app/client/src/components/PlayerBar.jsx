import { COLOR_NAME } from "../game/labels.js";
import { formatDuration, secondsUntil } from "../game/format.js";
import { useNow } from "../hooks/useNow.js";
import Clock from "./Clock.jsx";
import { Delta, UserLink } from "./common.jsx";
import { PieceIcon } from "./icons.jsx";

/** Индикатор соединения игрока; при обрыве — отсчёт до технического поражения. */
function Connection({ connection }) {
  const lost = connection && !connection.connected;
  const now = useNow(250, Boolean(lost));
  if (!connection) return null;
  if (!lost)
    return <span className="conn conn--ok" title="Игрок в сети" aria-label="Игрок в сети" />;
  const left = secondsUntil(connection.deadline, now);
  return (
    <span className="conn-lost" title="Соединение с игроком потеряно">
      <span className="conn conn--lost" />
      нет связи{left != null && <> · поражение через {formatDuration(left)}</>}
    </span>
  );
}

/**
 * Плашка игрока над или под полем: имя, рейтинг, число фигур, часы.
 * isYou — это вошедший пользователь; connection — показать индикатор соединения;
 * ratingChange — {before, after} после завершения партии.
 */
export default function PlayerBar({ color, user, score, seconds, active, isYou, won, connection, ratingChange, newTabLinks }) {
  return (
    <div className={`player player--${color}${active ? " player--active" : ""}`}>
      <div className={`avatar avatar--${color}`}>
        <PieceIcon color={color} kind="cross" size="60%" />
      </div>
      <div className="player__info">
        <div className="player__name">
          <UserLink user={user} newTab={newTabLinks} />
          {user?.rating != null && <span className="player__rating"> ({user.rating})</span>}
          {ratingChange && (
            <span className="player__delta">
              <Delta before={ratingChange.before} after={ratingChange.after} />
            </span>
          )}
          {isYou && <span className="badge badge--you">вы</span>}
          {won && <span className="badge badge--win">победа</span>}
        </div>
        <div className="player__sub">
          <PieceIcon color={color} kind="cross" /> {COLOR_NAME[color]} · фигур: <b>{score}</b>
          <Connection connection={connection} />
        </div>
      </div>
      <Clock seconds={seconds} active={active} />
    </div>
  );
}
