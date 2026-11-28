// Запросы редактора и собственных карт (контракт — app/API.md, раздел «Карты»).
import { get, post } from "./http.js";

export const customMapsApi = {
  /** Случайная схема для редактора; removal — доля убираемых стен 0..1 (больше — меньше стен). */
  generate: (size, removal) => post("/maps/generate", { size, removal }),
  /** Собственные карты вошедшего пользователя. */
  mine: () => get("/maps/mine"),
  /** Сохранить собственную карту → MapInfo. */
  create: (name, layout) => post("/maps/custom", { name, layout }),
};
