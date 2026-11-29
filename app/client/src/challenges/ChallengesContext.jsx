import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import { emitAck, useSocket, useSocketEvent } from "../socket/SocketContext.jsx";
import { choicePayload, closedMessage, removeChallenge, upsertChallenge } from "./challenges.js";

const ChallengesContext = createContext(null);

/**
 * Общее состояние «игры по сети» вне конкретной страницы:
 * вызовы (входящие и свой исходящий), открытый диалог вызова, последнее queue:status
 * и короткие уведомления (вызов отклонён, истёк…). Состояние живёт выше маршрутов,
 * потому что события приходят на любой странице, а сервер шлёт queue:status
 * сразу при подключении — ещё до того, как пользователь откроет экран «Играть».
 */
export function ChallengesProvider({ children }) {
  const { user, setUser } = useAuth();
  const { socket } = useSocket();
  const loggedIn = Boolean(user);

  const [incoming, setIncoming] = useState([]);
  const [outgoing, setOutgoing] = useState(null); // сервер разрешает один исходящий вызов
  const [queue, setQueue] = useState(null); // последнее queue:status, пока идёт поиск
  const [composer, setComposer] = useState(null); // диалог вызова: {target, choice, result}
  const [notices, setNotices] = useState([]); // [{key, text}]

  // Обработчики событий читают актуальные списки отсюда, не дожидаясь рендера.
  const current = useRef({ incoming, outgoing, composer });
  current.current = { incoming, outgoing, composer };

  const notify = useCallback((text) => setNotices((list) => [...list, { key: Date.now() + Math.random(), text }]), []);
  const dismissNotice = useCallback((key) => setNotices((list) => list.filter((n) => n.key !== key)), []);

  // Выход из учётной записи — забываем всё.
  useEffect(() => {
    if (loggedIn) return;
    setIncoming([]);
    setOutgoing(null);
    setQueue(null);
    setComposer(null);
    setNotices([]);
  }, [loggedIn]);

  // При каждом подключении (и переподключении) берём вызовы с сервера: после перезагрузки страницы
  // или обрыва связи ничего не теряется. Состояние очереди сервер присылает сам.
  useEffect(() => {
    if (!socket || !loggedIn) return undefined;
    const load = async () => {
      try {
        const reply = await emitAck(socket, "challenge:list");
        setIncoming(reply.incoming ?? []);
        setOutgoing(reply.outgoing?.[0] ?? null);
      } catch {
        // Не удалось — вызовы всё равно придут событиями.
      }
    };
    // Связь пропала — сервер мог убрать нас из очереди; если поиск продолжается, он пришлёт queue:status снова.
    const onDisconnect = () => setQueue(null);
    socket.on("connect", load);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) load();
    return () => {
      socket.off("connect", load);
      socket.off("disconnect", onDisconnect);
    };
  }, [socket, loggedIn]);

  useSocketEvent("queue:status", (data) => {
    setQueue(data.in_queue ? data : null);
    if (data.error) notify(data.error);
  });

  // Партия началась или закончилась — плашка «Вернуться в партию» обновляется без запроса к серверу.
  useSocketEvent("user:active_game", ({ game_id }) => setUser((u) => (u ? { ...u, active_game_id: game_id } : u)));

  useSocketEvent("challenge:incoming", (challenge) => setIncoming((list) => upsertChallenge(list, challenge)));

  useSocketEvent("challenge:closed", ({ id, reason }) => {
    const { incoming, outgoing, composer } = current.current;
    const mine = outgoing?.id === id ? outgoing : null;
    const theirs = incoming.find((c) => c.id === id);
    if (mine) setOutgoing(null);
    if (theirs) setIncoming((list) => removeChallenge(list, id));
    const challenge = mine ?? theirs;
    if (!challenge) return;
    // Принят — сервер присылает match:found, и Layout переводит в партию; диалог больше не нужен.
    if (reason === "accepted") {
      setComposer(null);
      return;
    }
    const text = closedMessage(reason, { outgoing: Boolean(mine), opponent: mine ? challenge.to.username : challenge.from.username });
    if (!text) return;
    // Свой вызов при открытом диалоге — итог показываем в диалоге, иначе — уведомлением в углу.
    if (mine && composer) setComposer((c) => c && { ...c, result: text });
    else notify(text);
  });

  const send = useCallback(
    async (username, choice) => {
      const reply = await emitAck(socket, "challenge:send", { username, ...choicePayload(choice) });
      setOutgoing(reply.challenge);
      // Выбор карты запоминаем: «Вызвать снова» предложит ту же карту.
      setComposer((c) => c && { ...c, choice, result: null });
    },
    [socket],
  );

  const cancel = useCallback(async () => {
    const challenge = current.current.outgoing;
    if (!challenge) return;
    try {
      await emitAck(socket, "challenge:cancel", { id: challenge.id });
    } finally {
      // Даже если вызов уже не действует на сервере (истёк), на экране он больше не нужен.
      setOutgoing((c) => (c?.id === challenge.id ? null : c));
    }
  }, [socket]);

  const answer = useCallback(
    async (id, accept) => {
      try {
        await emitAck(socket, accept ? "challenge:accept" : "challenge:decline", { id });
      } finally {
        setIncoming((list) => removeChallenge(list, id));
      }
    },
    [socket],
  );

  const openComposer = useCallback((target, choice = null) => setComposer({ target, choice, result: null }), []);
  const closeComposer = useCallback(() => setComposer(null), []);
  const clearResult = useCallback(() => setComposer((c) => c && { ...c, result: null }), []);

  const value = useMemo(
    () => ({
      incoming,
      outgoing,
      queue,
      composer,
      notices,
      send,
      cancel,
      accept: (id) => answer(id, true),
      decline: (id) => answer(id, false),
      openComposer,
      closeComposer,
      clearResult,
      dismissNotice,
    }),
    [incoming, outgoing, queue, composer, notices, send, cancel, answer, openComposer, closeComposer, clearResult, dismissNotice],
  );

  return <ChallengesContext.Provider value={value}>{children}</ChallengesContext.Provider>;
}

/** Вызовы, диалог вызова и уведомления. */
export function useChallenges() {
  return useContext(ChallengesContext);
}

/** Последнее queue:status, пока игрок ищет соперника (иначе null). */
export function useQueueStatus() {
  return useContext(ChallengesContext).queue;
}
