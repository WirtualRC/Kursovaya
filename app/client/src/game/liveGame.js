// Изменение состояния идущей партии по событиям сервера (чистые функции для хука useLiveGame).
// Состояние — GameView из события game:state; дальше его дополняют game:update и другие события.

/** Новое действие (game:update). Возвращает новое состояние, то же состояние, если действие
 *  уже известно (пришло вместе с полным game:state), или null, если действие пропущено
 *  и состояние надо запросить заново. */
export function withUpdate(game, update) {
  const known = game.actions.length;
  if (update.action.n <= known) return game;
  if (update.action.n !== known + 1) return null;
  return {
    ...game,
    actions: [...game.actions, update.action],
    turn: update.turn,
    series: update.series,
    actions_left: update.actions_left,
    clocks: update.clocks,
  };
}

/** Окончание партии (game:over): часы останавливаются. */
export function withOver(game, over) {
  const stopped = (c) => (c ? { ...c, running: false } : c);
  const clocks = over.clocks ?? game.clocks;
  return {
    ...game,
    status: "finished",
    result: over.result,
    rating_changes: over.rating_changes ?? null,
    clocks: clocks && { blue: stopped(clocks.blue), red: stopped(clocks.red) },
    draw_offer: null,
  };
}

/** Соединение игрока изменилось (game:connection). */
export function withConnection(game, { color, connected, deadline }) {
  return {
    ...game,
    connection: { ...game.connection, [color]: { connected, deadline: deadline ?? null } },
  };
}

/** Предложение ничьей сделано (by — цвет) или снято (null). */
export const withDrawOffer = (game, by) => ({ ...game, draw_offer: by });

/** Партия завершена или не состоялась — смотреть её можно только в записи. */
export const isGameOver = (game) => game.status === "finished" || game.status === "not_played";
