import { useMemo } from "react";
import { Modal } from "../../components/Modal.jsx";
import { Delta } from "../../components/common.jsx";
import { PieceIcon } from "../../components/icons.jsx";
import { countPieces, positionAt } from "../../game/position.js";
import { reasonText, resultTitle } from "../../game/labels.js";

/** Число фигур в конечной позиции партии. */
export function useFinalScore(game) {
  return useMemo(
    () => (game.map ? countPieces(positionAt(game.map.layout, game.actions)) : { blue: 0, red: 0 }),
    [game.map, game.actions],
  );
}

/** Строка итога в панели партии вместо счётчика серии. */
export function ResultLine({ game }) {
  const score = useFinalScore(game);
  return (
    <div className="series series--over">
      {reasonText(game.result?.reason)} · {score.blue} : {score.red}
    </div>
  );
}

/** Окно результата: итог, причина, счёт фигур и изменение рейтинга. */
export function ResultModal({ game, you, onClose, children }) {
  const score = useFinalScore(game);
  const { winner, reason } = game.result;
  const changes = game.rating_changes;
  // Участнику — его изменение рейтинга, наблюдателю — обоих игроков.
  const shown = changes ? (you ? [you] : ["blue", "red"]) : [];

  return (
    <Modal title="Партия окончена" onClose={onClose}>
      <div className={`result result--${winner ?? "draw"}`}>
        <div className="result__icon">{winner ? <PieceIcon color={winner} size="44px" /> : <span>½</span>}</div>
        <div className="result__title">{resultTitle(game.result, you)}</div>
        <div className="result__reason">{reasonText(reason)}</div>
        <div className="result__score">
          <span className="result__side">
            <PieceIcon color="blue" kind="square" /> {score.blue}
          </span>
          <span className="result__colon">:</span>
          <span className="result__side">
            {score.red} <PieceIcon color="red" kind="square" />
          </span>
        </div>
        {shown.length > 0 && (
          <div className="result__rating">
            {shown.map((color) => (
              <div key={color}>
                {you ? "Рейтинг" : game[color].username}: {changes[color].before} → <b>{changes[color].after}</b>{" "}
                <Delta before={changes[color].before} after={changes[color].after} />
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="modal__actions">
        <button className="btn btn--ghost" onClick={onClose}>
          Посмотреть позицию
        </button>
        {children}
      </div>
    </Modal>
  );
}
