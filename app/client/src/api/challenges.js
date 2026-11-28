// Запросы к REST API для вызовов (контракт — app/API.md).
import { get, query } from "./http.js";

export const challengesApi = {
  /** Поиск игроков по имени: [{id, username, rating, online}], до 10, сначала те, кто в сети. */
  searchUsers: (q) => get("/users/search" + query({ q })),
};
