import { formatClock } from "../game/format.js";
import { LOW_TIME } from "../game/clocks.js";

/** Часы игрока. active — сейчас его очередь (часы выделены светлым фоном). */
export default function Clock({ seconds, active }) {
  const low = seconds != null && seconds < LOW_TIME;
  return (
    <div className={`clock${active ? " clock--active" : ""}${low ? " clock--low" : ""}`} role="timer" aria-live="off">
      {formatClock(seconds)}
    </div>
  );
}
