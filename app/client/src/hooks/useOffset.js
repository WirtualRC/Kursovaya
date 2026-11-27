import { useSearchParams } from "react-router-dom";

/** Смещение постраничной таблицы в строке адреса (?offset=…): страница сохраняется при «Назад». */
export function useOffset(param = "offset") {
  const [params, setParams] = useSearchParams();
  const offset = Math.max(0, Number(params.get(param)) || 0);
  const setOffset = (value) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        if (value > 0) next.set(param, value);
        else next.delete(param);
        return next;
      },
      { replace: true },
    );
  return [offset, setOffset];
}
