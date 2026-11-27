import { useState } from "react";
import { Link } from "react-router-dom";
import { Confirm } from "../../components/Modal.jsx";
import { IconFlag, IconHandshake, IconPlus } from "../../components/icons.jsx";
import { useClocks } from "../../hooks/useClocks.js";
import { useReplay } from "../../hooks/useReplay.js";
import { cellKey } from "../../game/cells.js";
import { COLOR_GEN, COLOR_NAME, resultTitle } from "../../game/labels.js";
import GameScreen, { SeriesCounter } from "./GameScreen.jsx";
import { ResultLine, ResultModal } from "./GameResult.jsx";

/** Предложение ничьей: соперник получает уведомление с кнопками «Принять» и «Отклонить». */
function DrawOffer({ by, you, onAnswer }) {
  if (!by) return null;
  if (!you)
    return <div className="draw-offer">{COLOR_NAME[by]} предлагают ничью</div>;
  if (by === you)
    return <div className="draw-offer">Вы предложили ничью. Ждём ответа соперника.</div>;
  return (
    <div className="draw-offer draw-offer--incoming" role="alert">
      <span>Соперник предлагает ничью</span>
      <div className="draw-offer__buttons">
        <button className="btn btn--primary btn--sm" onClick={() => onAnswer(true)}>
          Принять
        </button>
        <button className="btn btn--dark btn--sm" onClick={() => onAnswer(false)}>
          Отклонить
        </button>
      </div>
    </div>
  );
}

/** Куда идти после партии: турнирная партия — к турниру, обычная — к поиску новой. */
function NextLink({ game, className }) {
  if (game.tournament)
    return (
      <Link className={className} to={`/tournaments/${game.tournament.id}`}>
        К турниру
      </Link>
    );
  return (
    <Link className={className} to="/play">
      <IconPlus /> Новая партия
    </Link>
  );
}

/** Идущая партия (или только что завершившаяся): игрок или наблюдатель. */
export default function LiveGame({ live, toast, showToast }) {
  const { game } = live;
  const you = game.you ?? null;
  const over = game.status === "finished";
  const replay = useReplay(game.actions.length);
  const clocks = useClocks(game.clocks, live.clocksAt);
  const [confirmResign, setConfirmResign] = useState(false);
  const [resultSeen, setResultSeen] = useState(false);

  const myTurn = !over && you !== null && game.turn === you;
  // Недопустимую клетку видно и без сервера: сообщаем сразу и не занимаем запрос,
  // чтобы следующий клик по допустимой клетке не потерялся. Окончательно проверяет сервер.
  const onCellClick = (cell) =>
    live.legal.has(cellKey(cell[0], cell[1])) ? live.act(cell) : showToast("Сюда действовать нельзя");
  const title = over
    ? resultTitle(game.result, you)
    : you
      ? myTurn
        ? "Ваша очередь"
        : "Очередь соперника"
      : `Ход ${COLOR_GEN[game.turn]}`;

  const actions = you ? (
    over ? (
      <NextLink game={game} className="btn btn--primary btn--wide" />
    ) : (
      <>
        <button className="btn btn--dark" onClick={live.offerDraw} disabled={Boolean(game.draw_offer)}>
          <IconHandshake /> Ничья
        </button>
        <button className="btn btn--dark" onClick={() => setConfirmResign(true)}>
          <IconFlag /> Сдаться
        </button>
      </>
    )
  ) : (
    <Link className="btn btn--dark btn--wide" to="/watch">
      Другие партии
    </Link>
  );

  return (
    <>
      <GameScreen
        game={game}
        replay={replay}
        clocks={clocks}
        activeColor={over ? null : game.turn}
        you={you}
        connection={over ? null : game.connection}
        legal={live.legal}
        interactive={myTurn && live.legal.size > 0}
        onCellClick={onCellClick}
        title={title}
        titleColor={over ? game.result?.winner : game.turn}
        status={over ? <ResultLine game={game} /> : <SeriesCounter turn={game.turn} series={game.series} actionsLeft={game.actions_left} />}
        extra={!over && <DrawOffer by={game.draw_offer} you={you} onAnswer={live.answerDraw} />}
        actions={actions}
        toast={toast}
        newTabLinks
      />

      {confirmResign && (
        <Confirm
          title="Сдаться?"
          text="Вы признаёте поражение. Партия завершится сразу."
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
          {you && <NextLink game={game} className="btn btn--primary" />}
        </ResultModal>
      )}
    </>
  );
}
