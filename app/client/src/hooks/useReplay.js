import { useCallback, useEffect, useState } from "react";

/**
 * Просмотр записи по шагам. total — число действий. ply === total — текущая (последняя) позиция:
 * пока игрок на ней, новые действия партии показываются сразу (live = true).
 * Стрелки ←/→ листают действия, Home/End — начало и конец.
 */
export function useReplay(total) {
  // null — следим за последним действием; число — зафиксированный шаг просмотра.
  const [fixed, setFixed] = useState(null);

  const clamp = useCallback((target) => (target >= total ? null : Math.max(0, target)), [total]);
  const goTo = useCallback((target) => setFixed(clamp(target)), [clamp]);
  // Шаг считается от актуального значения, поэтому быстрые нажатия не теряются.
  const step = useCallback((delta) => setFixed((p) => clamp((p ?? total) + delta)), [clamp, total]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.("input, select, textarea, [role=dialog]")) return;
      if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "Home") goTo(0);
      else if (e.key === "End") goTo(total);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goTo, step, total]);

  return {
    ply: fixed ?? total,
    total,
    live: fixed === null,
    goTo,
    first: () => goTo(0),
    prev: () => step(-1),
    next: () => step(1),
    last: () => goTo(total),
  };
}
