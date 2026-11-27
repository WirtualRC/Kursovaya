import { useEffect, useRef, useState } from "react";
import { mapsApi } from "../api/index.js";
import MapThumb from "../components/MapThumb.jsx";
import { ErrorBox, Loader } from "../components/common.jsx";
import { IconCheck, IconShuffle } from "../components/icons.jsx";
import { useRequest } from "../hooks/useRequest.js";
import { emitAck, useSocket, useSocketEvent } from "../socket/SocketContext.jsx";
import { formatDuration, formatTimeControl } from "../game/format.js";

const sameChoice = (a, b) => a && b && a.map_id === b.map_id && a.random_size === b.random_size;

function MapCard({ selected, disabled, onClick, children }) {
  return (
    <button className={"map-card" + (selected ? " map-card--selected" : "")} onClick={onClick} disabled={disabled} aria-pressed={selected}>
      {selected && (
        <span className="map-card__check">
          <IconCheck />
        </span>
      )}
      {children}
    </button>
  );
}

/** Карточка «Случайная карта» с выбором размера поля. */
function RandomCard({ sizes, size, onSize, selected, disabled, onSelect }) {
  const info = sizes.find((s) => s.size === size);
  return (
    <div className={"map-card map-card--random" + (selected ? " map-card--selected" : "")}>
      <button className="map-card__hit" onClick={onSelect} disabled={disabled} aria-pressed={selected} aria-label="Случайная карта" />
      {selected && (
        <span className="map-card__check">
          <IconCheck />
        </span>
      )}
      <div className="map-card__random">
        <IconShuffle />
      </div>
      <span className="map-card__name">Случайная карта</span>
      <label className="map-card__size">
        Размер
        <select
          className="input input--sm"
          value={size ?? ""}
          disabled={disabled}
          onChange={(e) => onSize(Number(e.target.value))}
        >
          {sizes.map((s) => (
            <option key={s.size} value={s.size}>
              {s.size}×{s.size}
            </option>
          ))}
        </select>
      </label>
      {info && <span className="map-card__meta">{formatTimeControl(info.initial_time, info.increment)}</span>}
    </div>
  );
}

/** Поиск соперника: время ожидания и окно рейтинга из queue:status. */
function Searching({ status, onCancel }) {
  return (
    <div className="search card">
      <div className="search__spinner" aria-hidden />
      <div className="search__text">
        <b>Ищем соперника…</b>
        <span className="muted">
          Ожидание {formatDuration(status?.waiting ?? 0)}
          {status?.window != null && <> · рейтинг ±{status.window}</>}
        </span>
      </div>
      <button className="btn btn--dark" onClick={onCancel}>
        Отменить поиск
      </button>
    </div>
  );
}

/** /play — выбор карты пула или случайной карты и поиск соперника. */
export default function PlayPage() {
  const { socket } = useSocket();
  const maps = useRequest(mapsApi.pool, []);
  const sizes = useRequest(mapsApi.sizes, []);
  const [choice, setChoice] = useState(null); // {map_id} или {random_size}
  const [randomSize, setRandomSize] = useState(null);
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Размер случайной карты по умолчанию — первый допустимый.
  useEffect(() => {
    if (randomSize == null && sizes.data?.length) setRandomSize(sizes.data[0].size);
  }, [sizes.data, randomSize]);

  useSocketEvent("queue:status", (data) => {
    setSearching(Boolean(data.in_queue));
    setStatus(data.in_queue ? data : null);
    if (data.error) setError(data.error);
  });

  // Поиск идёт, пока открыт экран «Играть»: уходя с него, покидаем очередь.
  const searchingRef = useRef(false);
  searchingRef.current = searching;
  useEffect(
    () => () => {
      if (searchingRef.current && socket?.connected) socket.emit("queue:leave", {});
    },
    [socket],
  );

  const find = async () => {
    setError(null);
    setBusy(true);
    try {
      await emitAck(socket, "queue:join", choice);
      setSearching(true);
      setStatus(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    try {
      await emitAck(socket, "queue:leave", {});
    } catch (e) {
      setError(e.message);
    }
    setSearching(false);
    setStatus(null);
  };

  const pickRandom = (size = randomSize) => setChoice({ random_size: size });

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1>Играть</h1>
          <p className="muted">Выберите карту или случайную карту нужного размера — система подберёт соперника с близким рейтингом.</p>
        </div>
      </div>

      <Loader loading={maps.loading || sizes.loading} error={maps.error || sizes.error}>
        <div className="map-grid">
          {maps.data?.map((m) => {
            const c = { map_id: m.id };
            return (
              <MapCard key={m.id} selected={sameChoice(choice, c)} disabled={searching} onClick={() => setChoice(c)}>
                <MapThumb layout={m.layout} />
                <span className="map-card__name">{m.name}</span>
                <span className="map-card__meta">
                  {m.size}×{m.size} · {formatTimeControl(m.initial_time, m.increment)}
                </span>
              </MapCard>
            );
          })}
          {sizes.data?.length > 0 && (
            <RandomCard
              sizes={sizes.data}
              size={randomSize}
              onSize={(s) => {
                setRandomSize(s);
                pickRandom(s);
              }}
              selected={choice?.random_size != null}
              disabled={searching}
              onSelect={() => pickRandom()}
            />
          )}
        </div>
        {maps.data?.length === 0 && <p className="muted">В пуле пока нет карт — можно сыграть на случайной.</p>}

        <div className="play-bar">
          {error && <ErrorBox>{error}</ErrorBox>}
          {searching ? (
            <Searching status={status} onCancel={cancel} />
          ) : (
            <button className="btn btn--primary btn--wide play-bar__go" disabled={!choice || busy || !socket} onClick={find}>
              Найти соперника
            </button>
          )}
        </div>
      </Loader>
    </div>
  );
}
