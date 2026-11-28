import { Link, Navigate, useParams } from "react-router-dom";
import { gamesApi } from "../../api/index.js";
import AnnulNote from "../../components/AnnulNote.jsx";
import { Loader, PlayerTag } from "../../components/common.jsx";
import { useReplay } from "../../hooks/useReplay.js";
import { useRequest } from "../../hooks/useRequest.js";
import { clocksAt } from "../../game/clocks.js";
import { formatDateTime } from "../../game/format.js";
import { GAME_STATUS, isGameLive, reasonText, resultTitle } from "../../game/labels.js";
import GameScreen from "./GameScreen.jsx";
import { ResultLine } from "./GameResult.jsx";

/** Просмотр записи: поле и панель без подсветки и кнопок, часы — остаток на выбранном действии. */
function Replay({ game }) {
  const replay = useReplay(game.actions.length);
  const clocks = clocksAt(game.actions, replay.ply, game.initial_time);
  const annulled = game.status === "annulled";
  return (
    <GameScreen
      // У аннулированной партии изменение рейтинга не показываем: оно отменено.
      game={annulled ? { ...game, rating_changes: null } : game}
      replay={replay}
      clocks={clocks}
      title={resultTitle(game.result)}
      titleColor={game.result?.winner}
      status={
        <>
          {annulled && <AnnulNote reason={game.annul_reason} />}
          <ResultLine game={game} />
        </>
      }
      extra={
        <div className="panel__dates">
          {game.started_at && <>Начало: {formatDateTime(game.started_at)}</>}
          {game.finished_at && <> · окончание: {formatDateTime(game.finished_at)}</>}
        </div>
      }
    />
  );
}

/** Партия не состоялась (неявка): поля нет, показываем только итог. */
function NotPlayed({ game }) {
  return (
    <div className="page page--narrow center-card">
      <div className="card waiting">
        <h1>Партия не состоялась</h1>
        {game.status === "annulled" && <AnnulNote reason={game.annul_reason} card />}
        <p>
          <PlayerTag color="blue" user={game.blue} /> — <PlayerTag color="red" user={game.red} />
        </p>
        {game.result && (
          <p className="muted">
            {resultTitle(game.result)} · {reasonText(game.result.reason)}
          </p>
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

/** /games/:id — просмотр сыгранной партии по шагам. */
export default function ReplayPage() {
  const { id } = useParams();
  const { data: game, loading, error } = useRequest(() => gamesApi.get(id), [id]);
  return (
    <Loader loading={loading} error={error} notFound="Партия не найдена">
      {game && <GameOrStatus game={game} />}
    </Loader>
  );
}

function GameOrStatus({ game }) {
  // Идущую партию смотрим вживую.
  if (isGameLive(game.status)) return <Navigate to={`/game/${game.id}`} replace />;
  if (!game.map)
    return game.status === "not_played" || game.status === "annulled" ? (
      <NotPlayed game={game} />
    ) : (
      <div className="page">Статус партии: {GAME_STATUS[game.status] ?? game.status}</div>
    );
  return <Replay key={game.id} game={game} />;
}
