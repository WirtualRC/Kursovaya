// Чистые функции вызовов и экрана «Играть»: подписи, отсчёт, изменение списков вызовов.
import { formatDuration, secondsUntil } from "../game/format.js";

/** Срок жизни вызова на сервере, с (для полоски оставшегося времени). */
export const CHALLENGE_TTL_SEC = 60;

// Выбор карты всегда хранится в одном виде: {map_id, random_size}, одно из полей — null.
export const randomChoice = (size) => ({ map_id: null, random_size: size });
export const poolChoice = (mapId) => ({ map_id: mapId, random_size: null });

/** Выбор карты, на которую игрок уже ищет соперника (queue:status). */
export function choiceFromStatus(status) {
  if (!status?.in_queue) return null;
  return status.map_id != null ? poolChoice(status.map_id) : randomChoice(status.random_size);
}

/** Выбор карты, на которой был брошен вызов (чтобы «Вызвать снова» предложил ту же карту). */
export const challengeChoice = (challenge) =>
  challenge.map ? poolChoice(challenge.map.id) : randomChoice(challenge.random_size);

/** Выбор карты → данные для queue:join и challenge:send: {map_id} или {random_size}. */
export function choicePayload(choice) {
  if (!choice) return null;
  return choice.map_id != null ? { map_id: choice.map_id } : { random_size: choice.random_size };
}

/** Один и тот же выбор карты. */
export const sameChoice = (a, b) => Boolean(a && b) && a.map_id === b.map_id && a.random_size === b.random_size;

/** Карта вызова: «случайная карта 12×12» или «карта «Лабиринт» 10×10». */
export function challengeMapLabel(challenge) {
  if (!challenge) return "";
  if (challenge.map) return `карта «${challenge.map.name}» ${challenge.map.size}×${challenge.map.size}`;
  return `случайная карта ${challenge.random_size}×${challenge.random_size}`;
}

/** Карта в состоянии поиска (queue:status): название из пула или случайная карта нужного размера. */
export function queueMapLabel(status, poolMaps = []) {
  if (!status) return "";
  if (status.map_id != null) {
    const m = poolMaps.find((x) => x.id === status.map_id);
    return m ? `${m.name} · ${m.size}×${m.size}` : "Карта пула";
  }
  return `Случайная карта · ${status.random_size}×${status.random_size}`;
}

/** Обратный отсчёт до истечения вызова: «0:48»; секунды округляются вверх, чтобы «0:00» означало конец. */
export function countdown(expiresAt, now = Date.now()) {
  const left = secondsUntil(expiresAt, now);
  return formatDuration(left == null ? 0 : Math.ceil(left));
}

/** Доля оставшегося времени вызова (0..1) — для полоски под карточкой. */
export function timeLeftShare(expiresAt, ttlSec, now = Date.now()) {
  const left = secondsUntil(expiresAt, now) ?? 0;
  return Math.min(1, Math.max(0, left / ttlSec));
}

/** Добавить вызов в список (повторно пришедший — заменить). */
export function upsertChallenge(list, challenge) {
  return [...list.filter((c) => c.id !== challenge.id), challenge];
}

/** Убрать вызов из списка по id. */
export const removeChallenge = (list, id) => list.filter((c) => c.id !== id);

/**
 * Сообщение о закрытии вызова (challenge:closed) для того, кто его видит.
 * outgoing — вызов отправлен нами; opponent — имя другой стороны.
 * null — показывать нечего: свои действия (отмена, отказ) и принятие (сразу переход в партию).
 */
export function closedMessage(reason, { outgoing, opponent }) {
  if (reason === "accepted") return null;
  if (outgoing) {
    const texts = {
      declined: `${opponent} отклонил вызов.`,
      expired: `${opponent} не ответил за минуту — вызов истёк.`,
      offline: `${opponent} ушёл с сайта — вызов отменён.`,
      failed: "Не удалось начать партию: кто-то из игроков уже играет.",
    };
    return texts[reason] ?? null;
  }
  const texts = {
    cancelled: `${opponent} отменил вызов.`,
    expired: `Вызов от ${opponent} истёк.`,
    offline: `${opponent} ушёл с сайта — вызов отменён.`,
    failed: "Не удалось начать партию: кто-то из игроков уже играет.",
  };
  return texts[reason] ?? null;
}

/** Найденный по имени игрок из результатов поиска (без учёта регистра). */
export function findByName(results, username) {
  const name = (username || "").toLowerCase();
  return results.find((u) => u.username.toLowerCase() === name) ?? null;
}
