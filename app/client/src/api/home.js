// Запросы главной страницы (контракт — app/API.md). Доступны и гостю.
import { get } from "./http.js";

export const homeApi = {
  /** {stats: {players, games_finished, games_live, tournaments_open, online}, live, tournaments, top} */
  get: () => get("/home"),
};
