import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Загрузка данных с сервера: {data, error, loading, reload, setData}.
 * load — функция, возвращающая промис; перезапускается при смене deps.
 * pollMs — обновлять данные с этим периодом (без индикатора загрузки, старые данные остаются на экране).
 */
export function useRequest(load, deps, { pollMs = 0, enabled = true } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: enabled });
  const loadRef = useRef(load);
  loadRef.current = load;
  // Номер запроса: ответ устаревшего запроса (после смены deps) не должен затирать новый.
  const seq = useRef(0);

  const run = useCallback(async (quiet) => {
    const id = ++seq.current;
    if (!quiet) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await loadRef.current();
      if (id === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (id === seq.current) setState((s) => ({ data: quiet ? s.data : null, error, loading: false }));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    run(false);
    if (!pollMs) return () => { seq.current++; };
    const timer = setInterval(() => run(true), pollMs);
    return () => {
      clearInterval(timer);
      seq.current++;
    };
  }, [...deps, pollMs, enabled, run]);

  const reload = useCallback(() => run(true), [run]);
  const setData = useCallback((update) => setState((s) => ({ ...s, data: typeof update === "function" ? update(s.data) : update })), []);

  return { ...state, reload, setData };
}
