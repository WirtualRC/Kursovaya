import { useMemo } from "react";
import { Link } from "react-router-dom";
import Board from "../../components/Board.jsx";
import MoveList from "../../components/MoveList.jsx";
import PlayerBar from "../../components/PlayerBar.jsx";
import ReplayNav from "../../components/ReplayNav.jsx";
import { PieceIcon } from "../../components/icons.jsx";
import { countPieces, positionAt } from "../../game/position.js";
import { lastCell } from "../../game/series.js";
import { formatTimeControl } from "../../game/format.js";
import { mapLabel } from "../../game/labels.js";

/**
 * Экран партии (рисунок 9): поле с плашками игроков сверху и снизу, справа — панель партии.
 * Общий для идущей партии, наблюдения и просмотра записи; различия передаются через свойства:
 *   replay — состояние просмотра по шагам (useReplay), clocks — секунды на часах обоих игроков,
 *   activeColor — чьи часы идут, you — цвет вошедшего игрока (null — наблюдатель),
 *   legal / interactive / onCellClick — выбор клетки, connection — соединения игроков,
 *   title / status / extra / actions — части панели, toast — короткое сообщение над полем.
 */
export default function GameScreen({
  game, replay, clocks, activeColor = null, you = null, connection = null,
  legal, interactive = false, onCellClick, title, titleColor, status, extra, actions, toast, newTabLinks = false,
}) {
  const { map, actions: record } = game;
  const board = useMemo(() => positionAt(map.layout, record, replay.ply), [map.layout, record, replay.ply]);
  const score = countPieces(board);
  const result = game.result;
  const changes = game.rating_changes;

  const bar = (color) => (
    <PlayerBar
      color={color}
      user={game[color]}
      score={score[color]}
      seconds={clocks[color]}
      active={activeColor === color}
      isYou={you === color}
      won={result?.winner === color}
      // Индикатор соединения — у соперника; наблюдатель видит обоих.
      connection={connection && you !== color ? connection[color] : null}
      ratingChange={changes?.[color]}
      newTabLinks={newTabLinks}
    />
  );

  return (
    <div className="game">
      <section className="board-col">
        {bar("blue")}
        <div className="board-frame">
          <Board
            layout={map.layout}
            board={board}
            legal={legal}
            last={lastCell(record, replay.ply)}
            turn={you}
            interactive={interactive && replay.live}
            onCellClick={onCellClick}
          />
          {!replay.live && (
            <button className="replay-badge" onClick={replay.last}>
              Просмотр: действие {replay.ply} из {replay.total} · к последнему
            </button>
          )}
          {toast && (
            <div className="toast" key={toast.id}>
              {toast.text}
            </div>
          )}
        </div>
        {bar("red")}
      </section>

      <aside className="panel">
        <div className="panel__head">
          <div className="panel__title">
            {titleColor && <PieceIcon color={titleColor} />}
            {title}
          </div>
          <div className="panel__meta">
            {mapLabel(map)}
            {game.initial_time != null && <> · {formatTimeControl(game.initial_time, game.increment)}</>}
            {game.tournament && (
              <>
                {" · "}
                <Link to={`/tournaments/${game.tournament.id}`} target={newTabLinks ? "_blank" : undefined}>
                  {game.tournament.name}, тур {game.tournament.round}
                </Link>
              </>
            )}
          </div>
        </div>
        {status}
        {extra}
        <MoveList actions={record} ply={replay.ply} live={replay.live} onSelect={replay.goTo} />
        <ReplayNav replay={replay} />
        {actions && <div className="panel__actions">{actions}</div>}
      </aside>
    </div>
  );
}

/** Счётчик серии: номер серии и три метки оставшихся действий цвета ходящего. */
export function SeriesCounter({ turn, series, actionsLeft }) {
  return (
    <div className={`series series--${turn}`}>
      <div className="series__label">Серия {series} · осталось действий</div>
      <div className="series__pips" aria-label={`Осталось действий: ${actionsLeft}`}>
        {[0, 1, 2].map((i) => (
          <span key={i} className={"pip" + (i < actionsLeft ? " pip--on" : "")} />
        ))}
        <b>{actionsLeft}</b>
      </div>
    </div>
  );
}
