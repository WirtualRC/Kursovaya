// Запросы к REST API (контракт — app/API.md).
import { get, patch, post, query } from "./http.js";

export { ApiError } from "./http.js";

export const authApi = {
  me: () => get("/auth/me"),
  login: (login, password) => post("/auth/login", { login, password }),
  register: (username, email, password) => post("/auth/register", { username, email, password }),
  logout: () => post("/auth/logout"),
  update: (changes) => patch("/auth/me", changes),
};

export const usersApi = {
  rating: (limit, offset) => get("/rating" + query({ limit, offset })),
  profile: (username) => get(`/users/${encodeURIComponent(username)}`),
  games: (username, limit, offset) => get(`/users/${encodeURIComponent(username)}/games` + query({ limit, offset })),
};

export const gamesApi = {
  get: (id) => get(`/games/${id}`),
  live: () => get("/games/live"),
};

export const mapsApi = {
  pool: () => get("/maps"),
  sizes: () => get("/maps/sizes"),
};

export const tournamentsApi = {
  list: (status) => get("/tournaments" + query({ status })),
  get: (id) => get(`/tournaments/${id}`),
  create: (data) => post("/tournaments", data),
  update: (id, data) => patch(`/tournaments/${id}`, data),
  cancel: (id) => post(`/tournaments/${id}/cancel`),
  register: (id) => post(`/tournaments/${id}/register`),
  unregister: (id) => post(`/tournaments/${id}/unregister`),
};

export const adminApi = {
  users: (q) => get("/admin/users" + query({ q })),
  block: (id) => post(`/admin/users/${id}/block`),
  unblock: (id) => post(`/admin/users/${id}/unblock`),
  maps: () => get("/admin/maps"),
  addMap: (name, layout) => post("/admin/maps", { name, layout }),
  disableMap: (id) => post(`/admin/maps/${id}/disable`),
  enableMap: (id) => post(`/admin/maps/${id}/enable`),
  tournaments: () => get("/admin/tournaments"),
  stats: () => get("/admin/stats"),
};
