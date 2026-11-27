import { Link } from "react-router-dom";
import { UserLink } from "../../components/common.jsx";
import { PieceIcon } from "../../components/icons.jsx";
import { useNow } from "../../hooks/useNow.js";
import { opponent } from "../../game/cells.js";
import { formatDuration, secondsUntil } from "../../game/format.js";

/**
 * Турнирная партия в статусе «запланирована»: игрок пришёл, соперника ещё нет.
 * no_show_deadline — когда неявившемуся засчитают поражение (нет, если тур ещё не начался).
 */
export default function WaitingOpponent({ game }) {
  const you = game.you;
  const opp = you ? opponent(you) : null;
  const deadline = game.no_show_deadline ?? null;
  const now = useNow(500, Boolean(deadline));
  const left = secondsUntil(deadline, now);

  return (
    <div className="page page--narrow center-card">
      <div className="card waiting">
        <div className="waiting__icon">
          <PieceIcon color="blue" size="32px" /> <PieceIcon color="red" kind="square" size="32px" />
        </div>
        {you ? (
          <>
            <h1>Ожидаем соперника</h1>
            <p>
              Соперник: <UserLink user={game[opp]} newTab /> <span className="muted">({game[opp].rating})</span>
            </p>
            {left != null && <p className="muted">Если соперник не придёт, через {formatDuration(left)} ему будет засчитана неявка.</p>}
          </>
        ) : (
          <>
            <h1>Партия ещё не началась</h1>
            <p className="muted">Игроки собираются. Страница обновится сама.</p>
          </>
        )}
        {game.tournament && (
          <p>
            <Link to={`/tournaments/${game.tournament.id}`}>
              {game.tournament.name}, тур {game.tournament.round}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
