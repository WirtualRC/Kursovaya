import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ErrorBox } from "../components/common.jsx";
import { emitAck, useSocket } from "../socket/SocketContext.jsx";
import "./bot.css";

const COLORS = [
  { id: "blue", name: "Синими" },
  { id: "red", name: "Красными" },
  { id: "random", name: "Случайно" },
];

function Segmented({ items, value, onChange, label }) {
  return (
    <div className="bot-seg" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="radio"
          aria-checked={value === it.id}
          className={"bot-seg__item" + (value === it.id ? " bot-seg__item--on" : "")}
          disabled={it.disabled}
          title={it.title}
          onClick={() => onChange(it.id)}
        >
          {it.name}
        </button>
      ))}
    </div>
  );
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Карточка «Сыграть с ботом» на экране «Играть»: партия против crossfish вне рейтинга. */
export default function BotCard() {
  const { socket } = useSocket();
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [size, setSize] = useState(10);
  const [level, setLevel] = useState("medium");
  const [color, setColor] = useState("blue");
  const [evalKind, setEvalKind] = useState("nnue");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!socket?.connected) return;
    emitAck(socket, "bot:status")
      .then(setStatus)
      .catch((e) => setError(e.message));
  }, [socket, socket?.connected]);

  const start = async () => {
    setError(null);
    setBusy(true);
    try {
      const useNet = status?.nnue && evalKind === "nnue";
      const { id } = await emitAck(socket, "bot:new", { size, level, color, eval: useNet ? "nnue" : "hce" });
      navigate(`/bot/${id}`);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  const available = status?.available;
  return (
    <section className="card play-panel bot-card">
      <h2>Сыграть с ботом</h2>
      <p className="muted play-panel__text">Партия против движка Crossfish на случайной карте, без ограничения по времени. Рейтинг не меняется.</p>
      {error && <ErrorBox>{error}</ErrorBox>}
      {status && !available && (
        <p className="muted play-panel__text">Бот недоступен: на сервере не установлен движок crossfish.</p>
      )}
      {available && (
        <>
          {status.active_game && (
            <Link className="btn btn--dark btn--wide bot-card__return" to={`/bot/${status.active_game}`}>
              Вернуться к партии с ботом
            </Link>
          )}
          <div className="bot-card__row">
            <span className="bot-card__label">Поле</span>
            <select className="input bot-card__select" value={size} onChange={(e) => setSize(Number(e.target.value))}>
              {status.sizes.map((s) => (
                <option key={s} value={s}>
                  {s}×{s}
                </option>
              ))}
            </select>
          </div>
          <div className="bot-card__row">
            <span className="bot-card__label">Сила</span>
            <Segmented label="Сила бота" value={level} onChange={setLevel} items={status.levels.map((l) => ({ ...l, name: capitalize(l.name) }))} />
          </div>
          <div className="bot-card__row">
            <span className="bot-card__label">Я играю</span>
            <Segmented label="Мой цвет" value={color} onChange={setColor} items={COLORS} />
          </div>
          <div className="bot-card__row">
            <span className="bot-card__label">Оценка</span>
            <Segmented
              label="Оценка позиции"
              value={status.nnue ? evalKind : "hce"}
              onChange={setEvalKind}
              items={[
                { id: "nnue", name: "Нейросеть", disabled: !status.nnue, title: status.nnue ? "" : "Файл нейросети не найден" },
                { id: "hce", name: "Ручная" },
              ]}
            />
          </div>
          <button className="btn btn--primary btn--wide" disabled={busy || !socket} onClick={start}>
            Играть с ботом
          </button>
        </>
      )}
    </section>
  );
}
