import MapThumb from "../../components/MapThumb.jsx";
import { Badge, UserLink } from "../../components/common.jsx";
import { IconCheck, IconShuffle, PieceIcon } from "../../components/icons.jsx";
import { useNow } from "../../hooks/useNow.js";
import { opponent } from "../../game/cells.js";
import { formatDuration, formatTimeControl, secondsUntil } from "../../game/format.js";
import { mapTitle } from "../../game/labels.js";
import "../../styles/maps.css";

function ChoiceCard({ selected, onClick, children }) {
  return (
    <button className={"map-card" + (selected ? " map-card--selected" : "")} onClick={onClick} aria-pressed={selected}>
      {selected && (
        <span className="map-card__check">
          <IconCheck />
        </span>
      )}
      {children}
    </button>
  );
}

/**
 * Выбор карты турнирной партии: карты набора турнира и, если задан размер, случайная карта.
 * Совпавший выбор — играем на нём, разный — сервер выбирает один из двух; не успевший за отсчёт
 * принимает выбор соперника.
 */
export default function MapChoice({ game, choice, onPick, toast }) {
  const now = useNow(250, Boolean(choice));
  // Наблюдателю состояние выбора не приходит — он ждёт начала партии.
  if (!game.you)
    return (
      <div className="page page--narrow center-card">
        <div className="card waiting">
          <h1>Игроки выбирают карту</h1>
          <p className="muted">Партия начнётся через несколько секунд.</p>
        </div>
      </div>
    );
  if (!choice) return <div className="loading">Выбор карты…</div>;

  const you = choice.you ?? game.you;
  const opp = opponent(you);
  const left = secondsUntil(choice.deadline, now);
  // your_pick: id карты, null — случайная карта, нет поля — ещё не выбрано. Выбор делается один раз.
  const picked = "your_pick" in choice;
  const pick = choice.your_pick;
  const choose = (mapId) => !picked && onPick(mapId);

  return (
    <div className="page">
      {toast && (
        <div className="toast toast--fixed" key={toast.id}>
          {toast.text}
        </div>
      )}
      <div className="page__head">
        <div>
          <h1>Выбор карты</h1>
          <p className="muted">
            {game.tournament ? `${game.tournament.name}, тур ${game.tournament.round}. ` : ""}
            Если выбор не совпадёт, система случайно возьмёт один из двух вариантов.
          </p>
        </div>
        <div className="countdown" aria-live="polite">
          {left != null ? formatDuration(left) : "—"}
        </div>
      </div>

      <div className="vs">
        {["blue", "red"].map((color) => (
          <div key={color} className={`vs__side vs__side--${color}`}>
            <PieceIcon color={color} />
            <UserLink user={game[color]} newTab />
            <span className="muted">({game[color].rating})</span>
            {color === you && <span className="badge badge--you">вы</span>}
            {color === opp &&
              (choice.picked?.[opp] ? <span className="badge badge--ok">выбрал</span> : <span className="badge">выбирает…</span>)}
          </div>
        ))}
      </div>

      <p className="muted">{picked ? "Ваш выбор принят. Ждём соперника или окончания отсчёта." : "Выберите карту — один раз."}</p>

      <div className={"map-grid" + (picked ? " map-grid--locked" : "")}>
        {choice.maps.map((m) => (
          <ChoiceCard key={m.id} selected={picked && pick === m.id} onClick={() => choose(m.id)}>
            <MapThumb layout={m.layout} />
            <span className="map-card__name">{mapTitle(m)}</span>
            <span className="map-card__meta">
              {m.size}×{m.size} · {formatTimeControl(m.initial_time, m.increment)}
            </span>
            {m.kind === "custom" && <Badge kind="custom">карта организатора</Badge>}
          </ChoiceCard>
        ))}
        {choice.random_map_size && (
          <ChoiceCard selected={picked && pick === null} onClick={() => choose(null)}>
            <div className="map-card__random">
              <IconShuffle />
            </div>
            <span className="map-card__name">Случайная карта</span>
            <span className="map-card__meta">
              {choice.random_map_size}×{choice.random_map_size}
            </span>
          </ChoiceCard>
        )}
      </div>
    </div>
  );
}
