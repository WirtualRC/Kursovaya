import { useEffect, useMemo, useState } from "react";
import Board from "../components/Board.jsx";
import { PieceIcon } from "../components/icons.jsx";
import { countPieces, positionAt } from "../game/position.js";
import { lastCell } from "../game/series.js";
import { COLOR_GEN, reasonText } from "../game/labels.js";
import { useReducedMotion } from "./useReducedMotion.js";
import { SHOWCASE_GAMES, colorAt, stepDelay } from "./showcase.js";

const RESULT_MS = 2600; // плашка результата
const FADE_MS = 600; // переход к следующей партии (совпадает с transition в home.css)
const FINISH_PAUSE_MS = 400; // пауза после последнего действия
const STATIC_MS = 9000; // без анимации: сколько показывать конечную позицию партии

/**
 * Цикл показательных партий. Фазы: play — действия идут одно за другим,
 * result — плашка итога, fade — поле гаснет и появляется следующая партия.
 * При prefers-reduced-motion показываются только конечные позиции, сменяющиеся раз в 9 секунд.
 */
function useShowcaseLoop(games, reduced) {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * games.length));
  const [ply, setPly] = useState(0);
  const [phase, setPhase] = useState("play");
  const total = games[index].actions.length;

  useEffect(() => {
    const next = () => {
      setIndex((i) => (i + 1) % games.length);
      setPly(0);
      setPhase("play");
    };
    let timer;
    if (reduced) timer = setTimeout(next, STATIC_MS);
    else if (phase === "play")
      timer = ply < total ? setTimeout(() => setPly(ply + 1), stepDelay(ply)) : setTimeout(() => setPhase("result"), FINISH_PAUSE_MS);
    else if (phase === "result") timer = setTimeout(() => setPhase("fade"), RESULT_MS);
    else timer = setTimeout(next, FADE_MS);
    return () => clearTimeout(timer);
  }, [games.length, reduced, index, phase, ply, total]);

  return reduced ? { index, ply: total, phase: "result" } : { index, ply, phase };
}

/** Плашка «игрока» над или под полем: имя, рейтинг, число фигур; подсветка — чья очередь. */
function ShowcasePlayer({ color, player, score, active, won }) {
  return (
    <div className={`showcase__player${active ? " showcase__player--active" : ""}`}>
      <span className={`avatar avatar--${color} showcase__avatar`}>
        <PieceIcon color={color} size="60%" />
      </span>
      <span className="showcase__name">
        {player.username} <span className="muted">({player.rating})</span>
        {won && <span className="badge badge--win">победа</span>}
      </span>
      <span className={`showcase__score showcase__score--${color}`} aria-label={`Фигур: ${score}`}>
        <PieceIcon color={color} kind="square" /> {score}
      </span>
    </div>
  );
}

/** Большое поле на главной: бесконечный показ быстро проигрываемых зрелищных партий. */
export default function ShowcaseBoard() {
  const reduced = useReducedMotion();
  const { index, ply, phase } = useShowcaseLoop(SHOWCASE_GAMES, reduced);
  const game = SHOWCASE_GAMES[index];
  const board = useMemo(() => positionAt(game.layout, game.actions, ply), [game, ply]);
  const score = countPieces(board);
  const over = phase !== "play";
  const turn = ply < game.actions.length ? colorAt(ply) : null;
  const winner = game.result.winner;

  const bar = (color) => (
    <ShowcasePlayer color={color} player={game[color]} score={score[color]} active={!over && turn === color} won={over && winner === color} />
  );

  return (
    <div className={`showcase${phase === "fade" ? " showcase--fade" : ""}`} role="region" aria-label="Пример партии">
      {bar("blue")}
      <div className="showcase__board">
        {/* key — новая партия рисуется с чистого листа, без анимации «снятия» фигур. */}
        <Board key={index} layout={game.layout} board={board} last={over ? null : lastCell(game.actions, ply)} />
        {over && (
          <div className={`showcase__result showcase__result--${winner}`}>
            <PieceIcon color={winner} kind="square" size="22px" />
            <div>
              <div className="showcase__result-title">Победа {COLOR_GEN[winner]}</div>
              <div className="showcase__result-sub">
                {reasonText(game.result.reason)} · {game.score.blue} : {game.score.red}
              </div>
            </div>
          </div>
        )}
      </div>
      {bar("red")}
    </div>
  );
}
