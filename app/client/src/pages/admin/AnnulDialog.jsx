import { useState } from "react";
import { adminApi } from "../../api/admin.js";
import { Modal } from "../../components/Modal.jsx";
import { ErrorBox } from "../../components/common.jsx";

const MAX_REASON = 200;

/** Окно аннулирования партии: причина обязательна; сервер пересчитывает рейтинги (и очки турнира). */
export default function AnnulDialog({ game, onClose, onDone }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const trimmed = reason.trim();

  const submit = async (e) => {
    e.preventDefault();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    try {
      await adminApi.annulGame(game.id, trimmed);
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={`Аннулировать партию №${game.id}?`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="modal__text adm-annul__who">
          {game.blue.username} — {game.red.username}
          {game.tournament && `, ${game.tournament.name}, тур ${game.tournament.round}`}
        </p>
        <div className="adm-warning">
          Итог партии перестанет учитываться: рейтинги всех игроков будут пересчитаны заново без неё
          {game.tournament ? ", а в турнире пересчитаются очки и места" : ""}. Отменить аннулирование нельзя.
        </div>
        <label className="field">
          <span>Причина (её увидят игроки)</span>
          <textarea
            className="input"
            rows={3}
            maxLength={MAX_REASON}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Например: договорной результат"
            required
            autoFocus
          />
          <small className="muted adm-counter">
            {reason.length} / {MAX_REASON}
          </small>
        </label>
        {error && <ErrorBox>{error}</ErrorBox>}
        <div className="modal__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Отмена
          </button>
          <button className="btn btn--danger" disabled={busy || !trimmed}>
            Аннулировать
          </button>
        </div>
      </form>
    </Modal>
  );
}
