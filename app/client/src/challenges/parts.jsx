// Мелкие элементы вызовов: точка «в сети», обратный отсчёт, полоска оставшегося времени.
import { useNow } from "../hooks/useNow.js";
import { CHALLENGE_TTL_SEC, countdown, timeLeftShare } from "./challenges.js";
import "../styles/play.css";

/** Точка «в сети» / «не в сети»; withText — с подписью. */
export function OnlineDot({ online, withText = false }) {
  const text = online ? "в сети" : "не в сети";
  return (
    <span className={"online" + (online ? " online--on" : "")} title={text}>
      <span className="online__dot" aria-hidden />
      {withText ? text : <span className="visually-hidden">{text}</span>}
    </span>
  );
}

/** Сколько осталось жить вызову: текст «0:48» и доля оставшегося времени (для полоски). */
export function useChallengeClock(expiresAt) {
  const now = useNow(250);
  return { text: countdown(expiresAt, now), share: timeLeftShare(expiresAt, CHALLENGE_TTL_SEC, now) };
}

/** Полоска оставшегося времени, тающая к нулю. */
export function TimeBar({ share }) {
  return (
    <span className="ch-bar" aria-hidden>
      <span className="ch-bar__fill" style={{ transform: `scaleX(${share})` }} />
    </span>
  );
}

/** Соперник: аватар-буква, имя, рейтинг и точка «в сети». */
export function OpponentLine({ user, online }) {
  return (
    <div className="opponent">
      <span className="avatar avatar--sm">{user.username[0].toUpperCase()}</span>
      <b>{user.username}</b>
      {user.rating != null && <span className="muted">({user.rating})</span>}
      {online !== undefined && <OnlineDot online={online} withText />}
    </div>
  );
}
