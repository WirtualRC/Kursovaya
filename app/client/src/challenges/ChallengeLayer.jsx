import { useEffect, useState } from "react";
import { IconClose } from "../components/icons.jsx";
import { useChallenges } from "./ChallengesContext.jsx";
import ChallengeDialog from "./ChallengeDialog.jsx";
import { challengeChoice, challengeMapLabel } from "./challenges.js";
import { TimeBar, useChallengeClock } from "./parts.jsx";

const NOTICE_MS = 8000;

/** Входящий вызов: кто, на какой карте, сколько осталось, «Принять» / «Отклонить». */
function IncomingCard({ challenge, onAccept, onDecline }) {
  const { text, share } = useChallengeClock(challenge.expires_at);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = (action) => async () => {
    setBusy(true);
    setError(null);
    try {
      await action(challenge.id);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  const { from } = challenge;
  return (
    <div className="ch-card ch-card--incoming" role="alert">
      <div className="ch-card__title">
        <b>{from.username}</b> <span className="muted">({from.rating})</span> вызывает вас
      </div>
      <div className="ch-card__meta">
        <span>{challengeMapLabel(challenge)}</span>
        <span className="ch-timer">{text}</span>
      </div>
      <TimeBar share={share} />
      {error && <div className="error-text">{error}</div>}
      <div className="ch-card__actions">
        <button className="btn btn--primary btn--sm" onClick={run(onAccept)} disabled={busy}>
          Принять
        </button>
        <button className="btn btn--dark btn--sm" onClick={run(onDecline)} disabled={busy}>
          Отклонить
        </button>
      </div>
    </div>
  );
}

/** Свой вызов, пока диалог свёрнут: отсчёт, «Открыть» и «Отменить». */
function OutgoingCard({ challenge, onOpen, onCancel }) {
  const { text, share } = useChallengeClock(challenge.expires_at);
  const [error, setError] = useState(null);
  const cancel = async () => {
    try {
      await onCancel();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <div className="ch-card" role="status">
      <div className="ch-card__title">
        Ожидаем ответа <b>{challenge.to.username}</b>…
      </div>
      <div className="ch-card__meta">
        <span>{challengeMapLabel(challenge)}</span>
        <span className="ch-timer">{text}</span>
      </div>
      <TimeBar share={share} />
      {error && <div className="error-text">{error}</div>}
      <div className="ch-card__actions">
        <button className="btn btn--dark btn--sm" onClick={onOpen}>
          Открыть
        </button>
        <button className="btn btn--ghost btn--sm" onClick={cancel}>
          Отменить вызов
        </button>
      </div>
    </div>
  );
}

/** Короткое уведомление (вызов отклонён, истёк…) — закрывается само через несколько секунд. */
function NoticeCard({ notice, onClose }) {
  // onClose устойчив (useCallback в провайдере), поэтому таймер не перезапускается при рендерах.
  useEffect(() => {
    const timer = setTimeout(() => onClose(notice.key), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice.key, onClose]);
  return (
    <div className="ch-card ch-card--notice" role="status">
      <button className="icon-btn ch-card__close" onClick={() => onClose(notice.key)} aria-label="Закрыть">
        <IconClose />
      </button>
      {notice.text}
    </div>
  );
}

/**
 * Вызовы поверх любой страницы: стопка карточек в углу (входящие, свой свёрнутый вызов, уведомления)
 * и диалог вызова. Layout просто рендерит этот компонент.
 */
export default function ChallengeLayer() {
  const { incoming, outgoing, composer, notices, accept, decline, cancel, openComposer, dismissNotice } = useChallenges();
  const showOutgoing = outgoing && !composer;
  return (
    <>
      {(incoming.length > 0 || showOutgoing || notices.length > 0) && (
        <div className="ch-stack" aria-live="polite">
          {incoming.map((c) => (
            <IncomingCard key={c.id} challenge={c} onAccept={accept} onDecline={decline} />
          ))}
          {showOutgoing && <OutgoingCard challenge={outgoing} onOpen={() => openComposer(outgoing.to, challengeChoice(outgoing))} onCancel={cancel} />}
          {notices.map((n) => (
            <NoticeCard key={n.key} notice={n} onClose={dismissNotice} />
          ))}
        </div>
      )}
      <ChallengeDialog />
    </>
  );
}

