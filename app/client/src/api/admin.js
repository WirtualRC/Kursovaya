// Запросы администрирования (контракт — раздел «Администрирование» в app/API.md).
// Таблицы принимают объект параметров {sort, order, limit, offset, ...фильтры} и отвечают {items, total, limit, offset}.
import { get, post, query } from "./http.js";

export const adminApi = {
  stats: () => get("/admin/stats"),

  users: (params) => get("/admin/users" + query(params)),
  block: (id) => post(`/admin/users/${id}/block`),
  unblock: (id) => post(`/admin/users/${id}/unblock`),
  setRole: (id, role) => post(`/admin/users/${id}/role`, { role }),

  games: (params) => get("/admin/games" + query(params)),
  annulGame: (id, reason) => post(`/admin/games/${id}/annul`, { reason }),

  maps: (params) => get("/admin/maps" + query(params)),
  addMap: (name, layout) => post("/admin/maps", { name, layout }),
  disableMap: (id) => post(`/admin/maps/${id}/disable`),
  enableMap: (id) => post(`/admin/maps/${id}/enable`),

  tournaments: (params) => get("/admin/tournaments" + query(params)),
  cancelTournament: (id) => post(`/tournaments/${id}/cancel`),

  ratingChanges: (params) => get("/admin/rating-changes" + query(params)),
};
