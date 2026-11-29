import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

/** Пользователь попросил уменьшить движение на экране (настройка ОС или браузера). */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia(QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const onChange = () => setReduced(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return reduced;
}
