// Русские подписи кодов, которые приходят с сервера.

export const COLOR_NAME = { blue: "Синие", red: "Красные" };
export const COLOR_GEN = { blue: "синих", red: "красных" };

/** Причина окончания партии. */
export const REASON = {
  position: "по положению на поле",
  timeout: "по времени",
  resign: "сдача",
  agreement: "по соглашению сторон",
  technical: "техническое поражение",
  no_show: "неявка",
};

export const reasonText = (reason) => REASON[reason] ?? reason ?? "";

export const GAME_STATUS = {
  scheduled: "запланирована",
  map_choice: "выбор карты",
  in_progress: "идёт",
  finished: "завершена",
  not_played: "не состоялась",
  annulled: "аннулирована",
};

/** Партия ещё не закончена (её можно открыть вживую). */
export const isGameLive = (status) => status === "scheduled" || status === "map_choice" || status === "in_progress";

export const TOURNAMENT_STATUS = {
  registration: "регистрация",
  in_progress: "идёт",
  finished: "завершён",
  cancelled: "отменён",
};

export const OUTCOME = { win: "победа", loss: "поражение", draw: "ничья" };

/** Заголовок итога: для участника — с его точки зрения, для наблюдателя — по цвету. */
export function resultTitle(result, you = null) {
  if (!result) return "";
  if (!result.winner) return "Ничья";
  if (you) return result.winner === you ? "Вы победили" : "Вы проиграли";
  return `Победа ${COLOR_GEN[result.winner]}`;
}

/** Счёт встречи для таблиц: «1 : 0», «½ : ½», «0 : 1». */
export function resultScore(result) {
  if (!result) return "";
  if (!result.winner) return "½ : ½";
  return result.winner === "blue" ? "1 : 0" : "0 : 1";
}

/** Название карты; у случайной карты названия нет. */
export function mapTitle(map) {
  if (!map) return "Карта не выбрана";
  return map.name ?? `Случайная карта`;
}

/** Название с размером: «Лабиринт · 12×12». */
export function mapLabel(map) {
  if (!map) return "Карта не выбрана";
  return `${mapTitle(map)} · ${map.size}×${map.size}`;
}
