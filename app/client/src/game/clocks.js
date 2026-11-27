// Часы игроков.

/** Остаток часов по состоянию с сервера: у идущих часов вычитаем время,
 *  прошедшее с получения состояния (elapsed, с). Решение о времени всё равно за сервером. */
export function clockLeft(clock, elapsed) {
  if (!clock) return null;
  return clock.running ? Math.max(0, clock.left - elapsed) : clock.left;
}

/** Остаток часов обоих игроков после первых `ply` действий записи.
 *  У каждого действия записан остаток часов сделавшего его игрока; до своего
 *  первого действия у игрока начальное время. */
export function clocksAt(actions, ply, initialTime) {
  const left = { blue: initialTime, red: initialTime };
  for (let i = 0; i < ply && i < actions.length; i++) left[actions[i].color] = actions[i].clock;
  return left;
}

/** Мало времени — часы выделяются красным. */
export const LOW_TIME = 20;
