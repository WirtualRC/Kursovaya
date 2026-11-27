import { useEffect, useState } from "react";

/** Текущее время (Date.now()), обновляемое с периодом periodMs, пока enabled. Для отсчётов на экране. */
export function useNow(periodMs = 1000, enabled = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), periodMs);
    return () => clearInterval(timer);
  }, [periodMs, enabled]);
  return now;
}
