import { useEffect, useState } from "react";
import { mapsApi } from "../api/index.js";
import { challengesApi } from "../api/challenges.js";
import MapThumb from "../components/MapThumb.jsx";
import { Modal } from "../components/Modal.jsx";
import { ErrorBox } from "../components/common.jsx";
import { useRequest } from "../hooks/useRequest.js";
import { formatTimeControl } from "../game/format.js";
import { useChallenges } from "./ChallengesContext.jsx";
import { challengeMapLabel, findByName, poolChoice, randomChoice } from "./challenges.js";
import { OpponentLine, TimeBar, useChallengeClock } from "./parts.jsx";

/** Выбор карты вызова: случайная карта нужного размера (основной режим) или карта пула. */
function MapChoiceField({ choice, onChange }) {
  const sizes = useRequest(mapsApi.sizes, []);
  const pool = useRequest(mapsApi.pool, []);
  const sizeList = sizes.data ?? [];
  const maps = pool.data ?? [];
  const isRandom = choice?.map_id == null;
  const sizeInfo = sizeList.find((s) => s.size === choice?.random_size);
  const map = maps.find((m) => m.id === choice?.map_id);

  // Пока выбор не задан — случайная карта первого допустимого размера.
  useEffect(() => {
    if (!choice && sizeList.length) onChange(randomChoice(sizeList[0].size));
  }, [choice, sizeList, onChange]);

  return (
    <fieldset className="ch-maps">
      <legend className="field__label">Карта</legend>
      <label className={"ch-option" + (isRandom ? " ch-option--on" : "")}>
        <input type="radio" name="ch-map" aria-label="Случайная карта" checked={isRandom} onChange={() => onChange(randomChoice(sizeInfo?.size ?? sizeList[0]?.size))} />
        <span className="ch-option__title">Случайная карта</span>
        <select
          className="input input--sm"
          value={choice?.random_size ?? sizeList[0]?.size ?? ""}
          onChange={(e) => onChange(randomChoice(Number(e.target.value)))}
          aria-label="Размер случайной карты"
        >
          {sizeList.map((s) => (
            <option key={s.size} value={s.size}>
              {s.size}×{s.size} · {formatTimeControl(s.initial_time, s.increment)}
            </option>
          ))}
        </select>
      </label>
      <label className={"ch-option" + (!isRandom ? " ch-option--on" : "")}>
        <input type="radio" name="ch-map" aria-label="Карта пула" checked={!isRandom} disabled={!maps.length} onChange={() => onChange(poolChoice(maps[0].id))} />
        <span className="ch-option__title">Карта пула</span>
        <select
          className="input input--sm"
          value={choice?.map_id ?? ""}
          disabled={!maps.length}
          onChange={(e) => onChange(poolChoice(Number(e.target.value)))}
          aria-label="Карта пула"
        >
          {isRandom && <option value="">— выбрать —</option>}
          {maps.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {m.size}×{m.size}
            </option>
          ))}
        </select>
      </label>
      {map && (
        <div className="ch-preview">
          <MapThumb layout={map.layout} />
          <span className="muted">
            {map.size}×{map.size} · {formatTimeControl(map.initial_time, map.increment)}
          </span>
        </div>
      )}
    </fieldset>
  );
}

/** Шаг 1: соперник, карта и кнопка «Бросить вызов». */
function Compose({ target, initialChoice, onSend, onClose }) {
  const [choice, setChoice] = useState(initialChoice);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Состояние «в сети» и рейтинг уточняем при открытии: из профиля они не приходят, а в поиске могли устареть.
  const lookup = useRequest(() => challengesApi.searchUsers(target.username), [target.username]);
  const found = lookup.data ? findByName(lookup.data, target.username) : null;
  const online = lookup.data ? Boolean(found?.online) : target.online;
  const opponent = { ...target, ...(found ?? {}) };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSend(opponent.username, choice);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="ch-dialog" onSubmit={submit}>
      <OpponentLine user={opponent} online={online} />
      <MapChoiceField choice={choice} onChange={setChoice} />
      <p className="ch-note muted">Рейтинговая партия, цвета — случайно. Соперник должен ответить за минуту.</p>
      {online === false && <p className="ch-note ch-note--warn">Игрок не в сети — вызвать его нельзя.</p>}
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          Отмена
        </button>
        <button type="submit" className="btn btn--primary" disabled={busy || !choice || online === false}>
          Бросить вызов
        </button>
      </div>
    </form>
  );
}

/** Шаг 2: ждём ответа соперника, вызов можно отменить или свернуть диалог. */
function Waiting({ challenge, onCancel, onHide }) {
  const { text, share } = useChallengeClock(challenge.expires_at);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const cancel = async () => {
    setBusy(true);
    try {
      await onCancel();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <div className="ch-dialog">
      <OpponentLine user={challenge.to} />
      <div className="ch-wait">
        <div className="search__spinner" aria-hidden />
        <div className="ch-wait__text">
          <b>Ожидаем ответа {challenge.to.username}…</b>
          <span className="muted">{challengeMapLabel(challenge)}</span>
        </div>
        <span className="ch-timer">{text}</span>
      </div>
      <TimeBar share={share} />
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" onClick={onHide}>
          Свернуть
        </button>
        <button type="button" className="btn btn--dark" onClick={cancel} disabled={busy}>
          Отменить вызов
        </button>
      </div>
    </div>
  );
}

/** Шаг 3: вызов не состоялся — объясняем почему. */
function Result({ text, onRetry, onClose }) {
  return (
    <div className="ch-dialog">
      <p className="ch-result">{text}</p>
      <div className="modal__actions">
        <button type="button" className="btn btn--ghost" onClick={onClose}>
          Закрыть
        </button>
        <button type="button" className="btn btn--primary" onClick={onRetry}>
          Вызвать снова
        </button>
      </div>
    </div>
  );
}

/** Диалог вызова (открывается с экрана «Играть» или из профиля игрока). */
export default function ChallengeDialog() {
  const { composer, outgoing, send, cancel, closeComposer, clearResult } = useChallenges();
  if (!composer) return null;
  let body;
  if (outgoing) body = <Waiting challenge={outgoing} onCancel={cancel} onHide={closeComposer} />;
  else if (composer.result) body = <Result text={composer.result} onRetry={clearResult} onClose={closeComposer} />;
  else body = <Compose target={composer.target} initialChoice={composer.choice} onSend={send} onClose={closeComposer} />;
  return (
    <Modal title="Вызов на партию" onClose={closeComposer}>
      {body}
    </Modal>
  );
}
