import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import Loading from "../components/Loading.jsx";
import { Confirm } from "../components/Modal.jsx";
import { ErrorBox } from "../components/common.jsx";
import { IconFlag, IconHandshake, IconPlus } from "../components/icons.jsx";
import { useClocks } from "../hooks/useClocks.js";
import { useReplay } from "../hooks/useReplay.js";
import { useToast } from "../hooks/useToast.js";
import { cellKey } from "../game/cells.js";
import { resultTitle } from "../game/labels.js";
import GameScreen, { SeriesCounter } from "../pages/game/GameScreen.jsx";
import { ResultLine, ResultModal } from "../pages/game/GameResult.jsx";
import { useBotGame } from "./useBotGame.js";
import "./bot.css";

const EVAL_NAME = { nnue: "нейросеть", hce: "ручная оценка" };

/** Оценка позиции ботом: вероятность победы синих — полоса и подпись. */
function BotEval({ bot }) {
  if (!bot) return null;
  const p = bot.blue_win_prob;
  return (
    <div className="bot-eval">
      <div className="bot-eval__head">
        <span>
          Бот: {bot.level_name}, {EVAL_NAME[bot.eval] ?? bot.eval}
        </span>
        {bot.thinking && <span className="bot-eval__thinking">думает…</span>}
      </div>
      {p != null && (
        <>
          <div className="bot-eval__bar" aria-hidden>
            <span style={{ width: `${Math.round(p * 100)}%` }} />
          </div>
          <div className="bot-eval__text">
            Шанс синих {Math.round(p * 100)}% · красных {Math.round((1 - p) * 100)}%
            {bot.depth != null && <> · глубина {bot.depth}</>}
          </div>
        </>
      )}
    </div>
  );
}

const newGameLink = (className) => (
  <Link className={className} to="/play">
    <IconPlus /> Новая партия
  </Link>
);

function BotGameView({ live, toast, showToast }) {
  const { user } = useAuth();
  const raw = live.game;
  // Имя человека сервер не знает (он не обращается к базе) — подставляем своё.
  const game = useMemo(() => {
    const me = { ...raw[raw.you], username: user?.username ?? "Вы", rating: user?.rating ?? null };
    return { ...raw, [raw.you]: me };
  }, [raw, user]);
  const you = game.you;
  const over = game.status === "finished";
  const replay = useReplay(game.actions.length);
  const clocks = useClocks(game.clocks, live.clocksAt);
  const [confirmResign, setConfirmResign] = useState(false);
  const [resultSeen, setResultSeen] = useState(false);

  const myTurn = !over && game.turn === you;
  const onCellClick = (cell) =>
    live.legal.has(cellKey(cell[0], cell[1])) ? live.act(cell) : showToast("Сюда действовать нельзя");
  const title = over ? resultTitle(game.result, you) : myTurn ? "Ваша очередь" : "Ходит бот";

  const offerDraw = async () => {
    const res = await live.offerDraw();
    if (res && !res.accepted) showToast("Бот отказался от ничьей: он считает, что стоит лучше");
  };

  const actions = over ? (
    newGameLink("btn btn--primary btn--wide")
  ) : (
    <>
      <button className="btn btn--dark" onClick={offerDraw}>
        <IconHandshake /> Ничья
      </button>
      <button className="btn btn--dark" onClick={() => setConfirmResign(true)}>
        <IconFlag /> Сдаться
      </button>
    </>
  );

  return (
    <>
      <GameScreen
        game={game}
        replay={replay}
        clocks={clocks}
        activeColor={over ? null : game.turn}
        you={you}
        legal={live.legal}
        interactive={myTurn && live.legal.size > 0}
        onCellClick={onCellClick}
        title={title}
        titleColor={over ? game.result?.winner : game.turn}
        status={
          over ? <ResultLine game={game} /> : <SeriesCounter turn={game.turn} series={game.series} actionsLeft={game.actions_left} />
        }
        extra={<BotEval bot={game.bot} />}
        actions={actions}
        toast={toast}
      />

      {confirmResign && (
        <Confirm
          title="Сдаться?"
          text="Партия с ботом завершится сразу. На рейтинг она не влияет."
          action="Сдаться"
          danger
          onCancel={() => setConfirmResign(false)}
          onOk={() => {
            setConfirmResign(false);
            live.resign();
          }}
        />
      )}

      {over && !resultSeen && (
        <ResultModal game={game} you={you} onClose={() => setResultSeen(true)}>
          {newGameLink("btn btn--primary")}
        </ResultModal>
      )}
    </>
  );
}

function BotGame({ id }) {
  const [toast, showToast] = useToast();
  const live = useBotGame(id, { onError: showToast });
  if (live.error && !live.game)
    return (
      <div className="page page--narrow">
        <h1>Партия с ботом недоступна</h1>
        <ErrorBox error={live.error} />
        <p>
          <Link to="/play">Играть</Link>
        </p>
      </div>
    );
  if (!live.game) return <Loading text="Подключение к партии…" />;
  return <BotGameView live={live} toast={toast} showToast={showToast} />;
}

/** /bot/:id — партия против бота crossfish (вне рейтинга, без записи в базу). */
export default function BotGamePage() {
  const { id } = useParams();
  return <BotGame key={id} id={id} />;
}
