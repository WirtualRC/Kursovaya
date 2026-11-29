// Чистые функции для диаграмм «Обзора».

/** Деления оси от нуля: «круглый» шаг, не больше maxTicks делений над нулём. niceTicks(7) → [0, 2, 4, 6, 8]. */
export function niceTicks(max, maxTicks = 4) {
  if (!(max > 0)) return [0, 1];
  const steps = [1, 2, 5];
  let step = 1;
  for (let mag = 1; ; mag *= 10) {
    const found = steps.map((s) => s * mag).find((s) => Math.ceil(max / s) <= maxTicks);
    if (found) {
      step = found;
      break;
    }
  }
  const top = Math.ceil(max / step) * step;
  const out = [];
  for (let v = 0; v <= top; v += step) out.push(v);
  return out;
}

/** Склонение по числу: plural(3, ["партия", "партии", "партий"]) → «партии». */
export function plural(n, [one, few, many]) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
  return many;
}

/** День из строки «2026-11-28» → «28.11» (без перевода часовых поясов: день уже посчитан сервером). */
export const shortDay = (day) => {
  const [, m, d] = day.split("-");
  return `${d}.${m}`;
};
