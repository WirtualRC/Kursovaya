import { useEffect, useRef, useState } from "react";
import { mapsApi } from "../api/index.js";
import MapThumb from "../components/MapThumb.jsx";
import { ErrorBox, Loader } from "../components/common.jsx";
import { IconCheck, IconShuffle } from "../components/icons.jsx";
import { useRequest } from "../hooks/useRequest.js";
import { emitAck, useSocket } from "../socket/SocketContext.jsx";
import { formatDuration, formatTimeControl } from "../game/format.js";
import { useChallenges } from "../challenges/ChallengesContext.jsx";
import PlayerSearch from "../challenges/PlayerSearch.jsx";
import { choiceFromStatus, choicePayload, poolChoice, queueMapLabel, randomChoice, sameChoice } from "../challenges/challenges.js";
import BotCard from "../bot/BotCard.jsx";
import "../styles/play.css";

function Check() {
  return (
    <span className="map-card__check">
      <IconCheck />
    </span>
  );
}

/** Главная карточка: случайная карта — основной режим, размер поля выбирается прямо в ней. */
function RandomHero({ sizes, size, onSize, selected, disabled }) {
  const info = sizes.find((s) => s.size === size);
  return (
    <section
      className={"hero card" + (selected ? " hero--selected" : "") + (disabled ? " hero--disabled" : "")}
      onClick={() => !disabled && onSize(size)}
      aria-label="Случайная карта — основной режим"
    >
      {selected && <Check />}
      <div className="hero__art" aria-hidden>
        <IconShuffle />
      </div>
      <div className="hero__body">
        <span className="hero__badge">Основной режим</span>
        <h2 className="hero__title">Случайная карта</h2>
        <p className="hero__text">Каждая партия — новое поле: схема создаётся в момент начала, заучить её заранее нельзя.</p>
        <div className="hero__sizes" role="radiogroup" aria-label="Размер поля">
          {sizes.map((s) => (
            <button
              key={s.size}
              type="button"
              role="radio"
              aria-checked={s.size === size}
              className={"size-chip" + (s.size === size ? " size-chip--on" : "")}
              disabled={disabled}
              onClick={(e) => {
                e.stopPropagation();
                onSize(s.size);
              }}
            >
              {s.size}×{s.size}
            </button>
          ))}
        </div>
        {info && (
          <div className="hero__meta">
            Поле {info.size}×{info.size} · контроль времени <b>{formatTimeControl(info.initial_time, info.increment)}</b>
          </div>
        )}
      </div>
    </section>
  );
}

/** Карточка карты пула. */
function PoolCard({ map, selected, disabled, onClick }) {
  return (
    <button className={"map-card" + (selected ? " map-card--selected" : "")} onClick={onClick} disabled={disabled} aria-pressed={selected}>
      {selected && <Check />}
      <MapThumb layout={map.layout} />
      <span className="map-card__name">{map.name}</span>
      <span className="map-card__meta">
        {map.size}×{map.size} · {formatTimeControl(map.initial_time, map.increment)}
      </span>
    </button>
  );
}

/** Подпись выбранной карты в панели поиска. */
function choiceLabel(choice, maps, sizes) {
  if (!choice) return "Карта не выбрана";
  if (choice.map_id != null) {
    const m = maps.find((x) => x.id === choice.map_id);
    return m ? `${m.name} · ${m.size}×${m.size} · ${formatTimeControl(m.initial_time, m.increment)}` : "Карта пула";
  }
  const s = sizes.find((x) => x.size === choice.random_size);
  return `Случайная карта · ${choice.random_size}×${choice.random_size}` + (s ? ` · ${formatTimeControl(s.initial_time, s.increment)}` : "");
}

/** Поиск соперника: время ожидания и окно рейтинга из queue:status. */
function Searching({ status, label, onCancel }) {
  return (
    <div className="search search--panel">
      <div className="search__spinner" aria-hidden />
      <div className="search__text">
        <b>Ищем соперника…</b>
        <span className="muted">{label}</span>
        <span className="muted">
          Ожидание {formatDuration(status?.waiting ?? 0)}
          {status?.window != null && <> · рейтинг ±{status.window}</>}
        </span>
      </div>
      <button className="btn btn--dark btn--sm" onClick={onCancel}>
        Отменить поиск
      </button>
    </div>
  );
}

/** /play — случайная карта (основной режим) или карта пула, поиск соперника и вызов конкретного игрока. */
export default function PlayPage() {
  const { socket } = useSocket();
  const { queue, openComposer } = useChallenges();
  const maps = useRequest(mapsApi.pool, []);
  const sizes = useRequest(mapsApi.sizes, []);
  const [choice, setChoice] = useState(null); // {map_id, random_size}
  const [randomSize, setRandomSize] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const searching = Boolean(queue);
  const poolMaps = maps.data ?? [];
  const sizeList = sizes.data ?? [];

  // По умолчанию — случайная карта первого допустимого размера: это основной режим.
  useEffect(() => {
    if (randomSize == null && sizeList.length) {
      setRandomSize(sizeList[0].size);
      setChoice((c) => c ?? randomChoice(sizeList[0].size));
    }
  }, [sizeList, randomSize]);

  // Поиск уже идёт (например, начат в другой вкладке) — показываем ту карту, на которую он идёт.
  const queueChoice = choiceFromStatus(queue);
  useEffect(() => {
    if (!queueChoice) return;
    setChoice((c) => (sameChoice(c, queueChoice) ? c : queueChoice));
    if (queueChoice.random_size != null) setRandomSize(queueChoice.random_size);
  }, [queueChoice?.map_id, queueChoice?.random_size]);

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
      await emitAck(socket, "queue:join", choicePayload(choice));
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
  };

  const pickRandom = (size) => {
    setRandomSize(size);
    setChoice(randomChoice(size));
  };

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1>Играть</h1>
          <p className="muted">Выберите карту — система подберёт соперника с близким рейтингом. Или вызовите знакомого игрока.</p>
        </div>
      </div>

      <Loader loading={maps.loading || sizes.loading} error={maps.error || sizes.error}>
        <div className="play-layout">
          {sizeList.length > 0 && (
            <div className="play-layout__hero">
              <RandomHero sizes={sizeList} size={randomSize} onSize={pickRandom} selected={choice?.random_size != null} disabled={searching} />
            </div>
          )}

          <aside className="play-layout__aside">
            <section className="card play-panel">
              <h2>Поиск соперника</h2>
              {error && <ErrorBox>{error}</ErrorBox>}
              {searching ? (
                <Searching status={queue} label={queueMapLabel(queue, poolMaps)} onCancel={cancel} />
              ) : (
                <>
                  <p className="play-panel__choice">{choiceLabel(choice, poolMaps, sizeList)}</p>
                  <button className="btn btn--primary btn--wide" disabled={!choice || busy || !socket} onClick={find}>
                    Найти соперника
                  </button>
                </>
              )}
            </section>

            <section className="card play-panel">
              <h2>Вызвать игрока</h2>
              <p className="muted play-panel__text">Рейтинговая партия с конкретным соперником. Он должен быть в сети и ответить за минуту.</p>
              <PlayerSearch onPick={(u) => openComposer(u, choice)} />
            </section>

            <BotCard />
          </aside>

          <section className="play-layout__pool">
            <h2>Карты пула</h2>
            <p className="muted play-panel__text">Постоянные схемы — для тех, кто хочет сыграть на знакомом поле.</p>
            {poolMaps.length > 0 ? (
              <div className="map-grid">
                {poolMaps.map((m) => {
                  const c = poolChoice(m.id);
                  return <PoolCard key={m.id} map={m} selected={sameChoice(choice, c)} disabled={searching} onClick={() => setChoice(c)} />;
                })}
              </div>
            ) : (
              <p className="muted">В пуле пока нет карт — играйте на случайной.</p>
            )}
          </section>
        </div>
      </Loader>
    </div>
  );
}
