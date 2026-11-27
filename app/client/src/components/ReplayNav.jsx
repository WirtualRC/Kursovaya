import { IconFirst, IconLast, IconNext, IconPrev } from "./icons.jsx";

/** Кнопки перехода к первому, предыдущему, следующему и последнему действию. */
export default function ReplayNav({ replay }) {
  const atStart = replay.ply === 0;
  const atEnd = replay.ply === replay.total;
  return (
    <div className="replay-nav">
      <button onClick={replay.first} disabled={atStart} title="В начало (Home)" aria-label="В начало">
        <IconFirst />
      </button>
      <button onClick={replay.prev} disabled={atStart} title="Назад (←)" aria-label="Назад">
        <IconPrev />
      </button>
      <button onClick={replay.next} disabled={atEnd} title="Вперёд (→)" aria-label="Вперёд">
        <IconNext />
      </button>
      <button onClick={replay.last} disabled={atEnd} title="К последнему действию (End)" aria-label="К последнему действию">
        <IconLast />
      </button>
    </div>
  );
}
