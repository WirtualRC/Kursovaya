import { useEffect } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext.jsx";
import Loading from "../../components/Loading.jsx";
import { ErrorBox } from "../../components/common.jsx";
import { useLiveGame } from "../../hooks/useLiveGame.js";
import { useToast } from "../../hooks/useToast.js";
import { isGameOver } from "../../game/liveGame.js";
import LiveGame from "./LiveGame.jsx";
import MapChoice from "./MapChoice.jsx";
import WaitingOpponent from "./WaitingOpponent.jsx";

/** /game/:id — партия в реальном времени: ожидание соперника, выбор карты, сама партия. */
function LiveGamePage({ id }) {
  const [toast, showToast] = useToast();
  const live = useLiveGame(id, { onError: showToast, onNotice: showToast });
  const { game } = live;
  const { refresh } = useAuth();

  // Партия началась или закончилась — у пользователя изменился признак идущей партии
  // (плашка «Вернуться в партию» в меню).
  const status = game?.status;
  useEffect(() => {
    if (status === "in_progress" || status === "finished") refresh();
  }, [status, refresh]);

  if (live.error && !game)
    return (
      <div className="page page--narrow">
        <h1>Партия недоступна</h1>
        <ErrorBox error={live.error} />
        <p>
          <Link to={`/games/${id}`}>Открыть запись партии</Link> · <Link to="/play">Играть</Link>
        </p>
      </div>
    );
  if (!game) return <Loading text="Подключение к партии…" />;

  // Партия закончилась ещё до того, как её открыли (или не состоялась из-за неявки, или сервер
  // прислал состояние без live-полей), — смотреть её можно только в записи. Партию, закончившуюся
  // на глазах у игрока, оставляем на экране: поверх неё — окно результата.
  if (isGameOver(game) && (isGameOver({ status: live.firstStatus }) || !game.clocks || !game.map))
    return <Navigate to={`/games/${id}`} replace />;

  if (game.status === "scheduled") return <WaitingOpponent game={game} />;
  if (game.status === "map_choice")
    return <MapChoice game={game} choice={live.mapChoice} onPick={live.pickMap} toast={toast} />;
  if (!game.map) return <Loading />;
  return <LiveGame live={live} toast={toast} showToast={showToast} />;
}

export default function GamePage() {
  const { id } = useParams();
  // key — при переходе к другой партии состояние начинается заново.
  return <LiveGamePage key={id} id={id} />;
}
