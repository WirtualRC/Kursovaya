// Мелкие общие элементы страниц.
import { Link } from "react-router-dom";
import { PieceIcon } from "./icons.jsx";
import { formatDelta } from "../game/format.js";

/** Ошибка загрузки или действия. */
export function ErrorBox({ error, children }) {
  if (!error && !children) return null;
  return (
    <div className="error-box" role="alert">
      {children ?? error.message ?? String(error)}
    </div>
  );
}

/** Состояние страницы при загрузке данных: индикатор, ошибка (404 — отдельный текст) или содержимое. */
export function Loader({ loading, error, notFound = "Не найдено", children }) {
  if (error)
    return error.status === 404 ? (
      <div className="page">
        <h1>{notFound}</h1>
        <p className="muted">
          <Link to="/">На главную</Link>
        </p>
      </div>
    ) : (
      <div className="page">
        <ErrorBox error={error} />
      </div>
    );
  if (loading) return <div className="loading">Загрузка…</div>;
  return children;
}

/** Имя пользователя — ссылка на профиль. */
export function UserLink({ user, newTab = false }) {
  if (!user) return <span className="muted">—</span>;
  if (user.bot) return <span className="user-link">{user.username}</span>; // бот: страницы профиля нет
  return (
    <Link className="user-link" to={`/users/${encodeURIComponent(user.username)}`} target={newTab ? "_blank" : undefined}>
      {user.username}
    </Link>
  );
}

/** Игрок с фигуркой своего цвета: «✕ name (1512)». */
export function PlayerTag({ color, user, rating = true }) {
  return (
    <span className="player-tag">
      <PieceIcon color={color} />
      <UserLink user={user} />
      {rating && user?.rating != null && <span className="muted"> ({user.rating})</span>}
    </span>
  );
}

/** Изменение рейтинга, окрашенное по знаку. */
export function Delta({ before, after }) {
  if (before == null || after == null) return <span className="muted">—</span>;
  const d = after - before;
  return <span className={`delta ${d > 0 ? "delta--up" : d < 0 ? "delta--down" : ""}`}>{formatDelta(before, after)}</span>;
}

/** Метка статуса (турнира, партии, блокировки). */
export function Badge({ kind = "", children }) {
  return <span className={`badge badge--${kind}`}>{children}</span>;
}

/** Число с подписью: статистика профиля и администрирования. */
export function Stat({ label, value, className = "" }) {
  return (
    <div className={`stat ${className}`}>
      <div className="stat__value">{value}</div>
      <div className="stat__label">{label}</div>
    </div>
  );
}

/** Переключение страниц таблицы. */
export function Pager({ total, limit, offset, onChange }) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.ceil(total / limit);
  return (
    <div className="pager">
      <button className="btn btn--dark btn--sm" disabled={page <= 1} onClick={() => onChange(offset - limit)}>
        Назад
      </button>
      <span className="muted">
        Страница {page} из {pages}
      </span>
      <button className="btn btn--dark btn--sm" disabled={page >= pages} onClick={() => onChange(offset + limit)}>
        Дальше
      </button>
    </div>
  );
}

/** Вкладки: items — [{id, label}]. */
export function Tabs({ items, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={"tab" + (value === t.id ? " tab--on" : "")} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
