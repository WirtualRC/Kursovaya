import { formatDate, formatDateTime } from "../../game/format.js";

/** Дата и под ней время: узкий столбец, чтобы широкие таблицы администрирования помещались на экран. */
export function DateTime({ iso }) {
  if (!iso) return <span className="muted">—</span>;
  const time = formatDateTime(iso).split(", ")[1];
  return (
    <span className="adm-datetime">
      {formatDate(iso)}
      <small className="muted">{time}</small>
    </span>
  );
}
