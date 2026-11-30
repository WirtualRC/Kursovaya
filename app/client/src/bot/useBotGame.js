import { useCallback, useEffect, useRef, useState } from "react";
import { emitAck, useSocket, useSocketEvent } from "../socket/SocketContext.jsx";
import { cellKey } from "../game/cells.js";
import { withOver, withUpdate } from "../game/liveGame.js";

const NO_CELLS = new Set();

/**
 * Партия против бота по Socket.IO (события bot:*). По форме как useLiveGame:
 * сервер шлёт bot:state / bot:update / bot:legal / bot:over с теми же полями, что и game:*.
 */
export function useBotGame(id, { onError } = {}) {
  const gameId = Number(id);
  const { socket } = useSocket();
  const [game, setGame] = useState(null);
  const [clocksAt, setClocksAt] = useState(() => performance.now());
  const [legal, setLegal] = useState(NO_CELLS);
  const [error, setError] = useState(null);
  const busy = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // События могут прийти пачкой до перерисовки, поэтому состояние держим и в ref.
  const gameRef = useRef(null);
  const replace = useCallback((next) => {
    gameRef.current = next;
    setGame(next);
  }, []);

  const join = useCallback(() => {
    if (!socket) return;
    emitAck(socket, "bot:join", { id: gameId }).catch((e) => setError(e));
  }, [socket, gameId]);

  useEffect(() => {
    if (!socket) return undefined;
    if (socket.connected) join();
    socket.on("connect", join);
    return () => {
      socket.off("connect", join);
      if (socket.connected) socket.emit("bot:leave", { id: gameId });
    };
  }, [socket, gameId, join]);

  const mine = (data) => data && Number(data.id) === gameId;

  useSocketEvent("bot:state", (data) => {
    if (!mine(data)) return;
    replace(data);
    setClocksAt(performance.now());
    setLegal(NO_CELLS);
    setError(null);
  });

  useSocketEvent("bot:update", (data) => {
    const g = gameRef.current;
    if (!mine(data) || !g) return;
    const next = withUpdate(g, data);
    if (next === null) return join(); // пропущено действие — запрашиваем состояние заново
    if (next === g) return;
    replace({ ...next, bot: data.bot ?? next.bot });
    setClocksAt(performance.now());
    setLegal(NO_CELLS);
  });

  useSocketEvent("bot:legal", (data) => {
    if (mine(data)) setLegal(new Set(data.cells.map(([r, c]) => cellKey(r, c))));
  });

  useSocketEvent("bot:over", (data) => {
    if (!mine(data) || !gameRef.current) return;
    replace({ ...withOver(gameRef.current, data), bot: data.bot ?? gameRef.current.bot });
    setClocksAt(performance.now());
    setLegal(NO_CELLS);
  });

  const send = useCallback(
    async (event, data = {}) => {
      if (busy.current) return null;
      busy.current = true;
      try {
        return await emitAck(socket, event, { id: gameId, ...data });
      } catch (e) {
        onErrorRef.current?.(e.message);
        return null;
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
    error,
    act: (cell) => send("bot:act", { cell }),
    resign: () => send("bot:resign"),
    offerDraw: () => send("bot:draw"),
  };
}
