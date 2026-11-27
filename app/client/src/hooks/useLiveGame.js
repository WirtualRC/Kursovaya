import { useCallback, useEffect, useRef, useState } from "react";
import { emitAck, useSocket, useSocketEvent } from "../socket/SocketContext.jsx";
import { cellKey } from "../game/cells.js";
import { withConnection, withDrawOffer, withOver, withUpdate } from "../game/liveGame.js";

const NO_CELLS = new Set();

/**
 * Идущая партия по Socket.IO.
 * При входе — game:join (после переподключения сокета — снова: так игрок возвращается после обрыва
 * и получает актуальное состояние), при уходе — game:leave.
 * Возвращает состояние партии (GameView с live-полями), допустимые клетки, состояние выбора карты
 * и действия игрока. Ошибки действий передаются в onError, прочие сообщения — в onNotice.
 */
export function useLiveGame(id, { onError, onNotice } = {}) {
  const gameId = Number(id);
  const { socket } = useSocket();
  const [game, setGame] = useState(null);
  // Момент получения состояния часов (performance.now()) — от него идут часы на клиенте.
  const [clocksAt, setClocksAt] = useState(() => performance.now());
  const [legal, setLegal] = useState(NO_CELLS);
  const [mapChoice, setMapChoice] = useState(null);
  const [error, setError] = useState(null);
  // Статус партии в первом полученном состоянии: завершённую партию открываем в записи.
  const [firstStatus, setFirstStatus] = useState(null);
  const busy = useRef(false);
  const handlers = useRef({ onError, onNotice });
  handlers.current = { onError, onNotice };

  // События могут прийти пачкой до перерисовки (последнее действие и сразу game:over),
  // поэтому актуальное состояние держим в ref и меняем его синхронно.
  const gameRef = useRef(null);
  const replace = useCallback((next) => {
    gameRef.current = next;
    setGame(next);
  }, []);

  const join = useCallback(() => {
    if (!socket) return;
    emitAck(socket, "game:join", { id: gameId }).catch((e) => setError(e));
  }, [socket, gameId]);

  useEffect(() => {
    if (!socket) return undefined;
    if (socket.connected) join();
    socket.on("connect", join);
    return () => {
      socket.off("connect", join);
      if (socket.connected) socket.emit("game:leave", { id: gameId });
    };
  }, [socket, gameId, join]);

  const mine = (data) => data && Number(data.id) === gameId;

  useSocketEvent("game:state", (data) => {
    if (!mine(data)) return;
    replace(data);
    setClocksAt(performance.now());
    setLegal(NO_CELLS);
    setError(null);
    setFirstStatus((s) => s ?? data.status);
  });

  useSocketEvent("game:update", (data) => {
    const g = gameRef.current;
    if (!mine(data) || !g) return;
    const next = withUpdate(g, data);
    if (next === null) return join(); // пропущено действие — запрашиваем состояние заново
    if (next === g) return;
    replace(next);
    setClocksAt(performance.now());
    // Допустимые клетки придут отдельным game:legal тому, чья теперь очередь.
    setLegal(NO_CELLS);
  });

  useSocketEvent("game:legal", (data) => {
    if (mine(data)) setLegal(new Set(data.cells.map(([r, c]) => cellKey(r, c))));
  });

  useSocketEvent("game:over", (data) => {
    if (!mine(data) || !gameRef.current) return;
    replace(withOver(gameRef.current, data));
    setClocksAt(performance.now());
    setLegal(NO_CELLS);
  });

  useSocketEvent("game:draw_offered", (data) => {
    if (mine(data) && gameRef.current) replace(withDrawOffer(gameRef.current, data.by));
  });

  useSocketEvent("game:draw_declined", (data) => {
    const g = gameRef.current;
    if (!mine(data) || !g) return;
    replace(withDrawOffer(g, null));
    if (g.you && data.by !== g.you) handlers.current.onNotice?.("Соперник отклонил ничью");
  });

  useSocketEvent("game:connection", (data) => {
    if (mine(data) && gameRef.current) replace(withConnection(gameRef.current, data));
  });

  useSocketEvent("mapchoice:state", (data) => {
    if (mine(data)) setMapChoice(data);
  });

  /** Отправить действие игрока; одновременно — не больше одного запроса. */
  const send = useCallback(
    async (event, data = {}) => {
      if (busy.current) return;
      busy.current = true;
      try {
        await emitAck(socket, event, { id: gameId, ...data });
      } catch (e) {
        handlers.current.onError?.(e.message);
      } finally {
        busy.current = false;
      }
    },
    [socket, gameId],
  );

  return {
    game,
    clocksAt,
    legal,
    mapChoice,
    error,
    firstStatus,
    act: (cell) => send("game:act", { cell }),
    resign: () => send("game:resign"),
    offerDraw: () => send("game:draw_offer"),
    answerDraw: (accept) => send("game:draw_answer", { accept }),
    pickMap: (mapId) => send("mapchoice:pick", { map_id: mapId }),
  };
}
