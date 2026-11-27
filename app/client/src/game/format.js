// Форматирование чисел, времени и дат для интерфейса.

const pad2 = (n) => String(n).padStart(2, "0");

/** Десятичная запятая: 0.5 → «0,5». */
export const decimal = (x) => String(x).replace(".", ",");

/** Часы игрока: «4:59»; меньше 10 секунд — с десятыми, «0:07,3». */
export function formatClock(sec) {
  if (sec == null || !Number.isFinite(sec)) return "–:––";
  sec = Math.max(0, sec);
  if (sec < 10) return `0:${(Math.floor(sec * 10) / 10).toFixed(1).padStart(4, "0").replace(".", ",")}`;
  const whole = Math.floor(sec);
  return `${Math.floor(whole / 60)}:${pad2(whole % 60)}`;
}

/** Длительность в целых секундах: «1:05». */
export function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`;
}

/** Контроль времени: 120 с и 0 → «2:00 + 0 с», 200 и 0.5 → «3:20 + 0,5 с». */
export function formatTimeControl(initial, increment) {
  if (initial == null) return "";
  return `${formatDuration(initial)} + ${decimal(+increment || 0)} с`;
}

/** Изменение рейтинга: «+12», «−8», «±0». */
export function formatDelta(before, after) {
  const d = Math.round(after - before);
  if (d > 0) return `+${d}`;
  if (d < 0) return `−${-d}`;
  return "±0";
}

/** Очки турнира: 1.5 → «1,5». */
export const formatPoints = (p) => decimal(+p);

/** Дата и время по местному времени: «27.11.2026, 18:05». */
export function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Только дата: «27.11.2026». */
export function formatDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** ISO (UTC) → значение поля datetime-local по местному времени. */
export function isoToLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Значение datetime-local (местное время) → ISO в UTC; пустое или неверное → null. */
export function localInputToIso(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Сколько секунд осталось до момента `iso` (не меньше нуля). */
export function secondsUntil(iso, now = Date.now()) {
  if (!iso) return null;
  return Math.max(0, (Date.parse(iso) - now) / 1000);
}
