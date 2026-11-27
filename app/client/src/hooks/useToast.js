import { useCallback, useEffect, useState } from "react";

const TOAST_MS = 2200;

/** Короткое сообщение, которое само исчезает: [toast | null, show(text)]. */
export function useToast() {
  const [toast, setToast] = useState(null);
  const show = useCallback((text) => setToast({ text, id: Date.now() + Math.random() }), []);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  return [toast, show];
}
