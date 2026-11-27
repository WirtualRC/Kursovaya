import { useEffect, useMemo, useRef } from "react";
import { cellName } from "../game/cells.js";
import { groupBySeries } from "../game/series.js";
import { PieceIcon } from "./icons.jsx";

/** Запись партии по сериям: строка — серия из трёх действий, отмеченная цветом игрока.
 *  ply — номер показанного действия; клик по действию — переход к нему. */
export default function MoveList({ actions, ply, live, onSelect, emptyText }) {
  const groups = useMemo(() => groupBySeries(actions), [actions]);
  const ref = useRef(null);

  // На текущей позиции запись прокручивается к последнему действию.
  useEffect(() => {
    if (live && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [actions.length, live]);

  if (!groups.length)
    return (
      <div className="moves moves--empty">
        <PieceIcon color="blue" size="28px" />
        <p>{emptyText ?? "Действий ещё не было. Синие начинают."}</p>
      </div>
    );

  return (
    <div className="moves" ref={ref}>
      {groups.map((g) => (
        <div key={g.series} className={`moves__row moves__row--${g.color}`}>
          <span className="moves__n">{g.series}.</span>
          <span className={`moves__dot moves__dot--${g.color}`} />
          {g.actions.map((a) => (
            <button
              key={a.n}
              className={"move" + (ply === a.n ? " move--current" : "")}
              onClick={() => onSelect(a.n)}
              title={a.kind === "capture" ? "Захват" : "Постановка"}
            >
              {a.kind === "capture" && <span className="move__cap">×</span>}
              {cellName(a.cell)}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
