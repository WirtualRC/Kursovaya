import { createContext, useContext, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { useAuth } from "../auth/AuthContext.jsx";

const SocketContext = createContext({ socket: null, connected: false, lost: false });

/**
 * Одно соединение Socket.IO на вошедшего пользователя. Сервер принимает соединение
 * только с cookie сессии, поэтому сокет создаётся после входа и закрывается при выходе.
 * Переподключение после обрыва делает сам socket.io-client.
 */
export function SocketProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  // Соединение было и пропало — показываем предупреждение (а не при первой загрузке).
  const [lost, setLost] = useState(false);

  useEffect(() => {
    if (userId === null) return undefined;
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
  }, [userId]);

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
