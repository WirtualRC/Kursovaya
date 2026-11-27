import { useEffect, useState } from "react";
import { clockLeft } from "../game/clocks.js";

/**
 * Плавно идущие часы обоих игроков по состоянию с сервера (перерисовка ~10 раз в секунду).
 * clocks — {blue: {left, running}, red: {...}}, receivedAt — performance.now() в момент,
 * когда это состояние пришло: от него и отсчитывается время идущих часов.
 */
export function useClocks(clocks, receivedAt) {
  const [, setTick] = useState(0);
  const running = Boolean(clocks && (clocks.blue?.running || clocks.red?.running));

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => setTick((t) => t + 1), 100);
    return () => clearInterval(timer);
  }, [running]);

  if (!clocks) return { blue: null, red: null };
  const elapsed = (performance.now() - receivedAt) / 1000;
  return { blue: clockLeft(clocks.blue, elapsed), red: clockLeft(clocks.red, elapsed) };
}
