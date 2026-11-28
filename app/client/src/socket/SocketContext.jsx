import { createContext, useContext, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { useAuth } from "../auth/AuthContext.jsx";

const SocketContext = createContext({ socket: null, connected: false, lost: false });

/**
 * Одно соединение Socket.IO. Гость тоже подключается — для наблюдения за партиями.
 * Сервер узнаёт пользователя по cookie сессии при подключении, поэтому при входе и выходе
 * соединение открывается заново. Переподключение после обрыва делает сам socket.io-client.
 */
export function SocketProvider({ children }) {
  const { user, ready } = useAuth();
  // Ключ соединения: пока не знаем, вошёл ли пользователь, — не подключаемся.
  const identity = ready ? (user?.id ?? "guest") : null;
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  // Соединение было и пропало — показываем предупреждение (а не при первой загрузке).
  const [lost, setLost] = useState(false);

  useEffect(() => {
    if (identity === null) return undefined;
    const s = io({ path: "/socket.io", withCredentials: true });
    const onConnect = () => {
      setConnected(true);
      setLost(false);
    };
    const onDisconnect = () => {
      setConnected(false);
      setLost(true);
    };
    s.on("connect", onConnect);
    s.on("disconnect", onDisconnect);
    setSocket(s);
    return () => {
      s.off("connect", onConnect);
      s.off("disconnect", onDisconnect);
      s.disconnect();
      setSocket(null);
      setConnected(false);
      setLost(false);
    };
  }, [identity]);

  return <SocketContext.Provider value={{ socket, connected, lost }}>{children}</SocketContext.Provider>;
}

export function useSocket() {
  return useContext(SocketContext);
}

/** Подписка на событие сервера; обработчик можно менять между рендерами без переподписки. */
export function useSocketEvent(event, handler) {
  const { socket } = useSocket();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    if (!socket) return undefined;
    const listener = (data) => ref.current(data);
    socket.on(event, listener);
    return () => socket.off(event, listener);
  }, [socket, event]);
}

const ACK_TIMEOUT_MS = 8000;

/** Отправить событие и дождаться ack: {ok: true, ...} → результат, {error} → исключение. */
export async function emitAck(socket, event, data = {}) {
  if (!socket || !socket.connected) throw new Error("Нет соединения с сервером");
  let reply;
  try {
    reply = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck(event, data);
  } catch {
    throw new Error("Сервер не ответил");
  }
  if (!reply || reply.error) throw new Error(reply?.error || "Ошибка сервера");
  return reply;
}
