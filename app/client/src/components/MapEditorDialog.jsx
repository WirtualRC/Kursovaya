import { useRef, useState } from "react";
import { emptyLayout } from "../game/layoutEdit.js";
import MapEditor from "./MapEditor.jsx";
import { Modal } from "./Modal.jsx";
import { ErrorBox } from "./common.jsx";
import "../styles/maps.css";

const DEFAULT_SIZE = 12;
const NAME_MAX = 64;

/**
 * Окно создания карты: название и редактор схемы поля.
 * onSave({name, layout}) — сохранение (возвращает Promise); после успеха окно закрывается через onClose,
 * при ошибке её текст показывается в окне. Так окно подходит и для собственных карт (POST /api/maps/custom),
 * и для карт пула (POST /api/admin/maps).
 * title, saveLabel — заголовок и надпись кнопки; hint — пояснение под названием;
 * initialName, initialLayout — начальные значения (например, копия существующей карты).
 */
export default function MapEditorDialog({
  title = "Новая карта",
  saveLabel = "Сохранить",
  hint = null,
  initialName = "",
  initialLayout = null,
  onSave,
  onClose,
}) {
  const initial = useRef(initialLayout ?? emptyLayout(DEFAULT_SIZE));
  const [name, setName] = useState(initialName);
  const [layout, setLayout] = useState(initial.current);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  // Отмена в редакторе возвращает тот же объект схемы, поэтому сравнения по ссылке достаточно.
  const dirty = layout !== initial.current || name !== initialName;

  // Окно закрывается и по Esc, и по щелчку мимо него — нарисованную карту легко потерять, поэтому спрашиваем.
  const requestClose = () => {
    if (busy) return;
    if (dirty && !confirmClose) setConfirmClose(true);
    else onClose();
  };

  const save = async () => {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) return setError("Укажите название карты");
    setError(null);
    setBusy(true);
    try {
      await onSave({ name: trimmed, layout });
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={title} onClose={requestClose}>
      {/* Не <form>: окно может открываться из другой формы (турнира), а вложенные формы недопустимы. */}
      <div className="form map-editor-dialog">
        <label className="field map-editor-dialog__name">
          <span>Название</span>
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
            maxLength={NAME_MAX}
            autoFocus
          />
        </label>
        {hint && <p className="muted map-editor-dialog__hint">{hint}</p>}
        <MapEditor value={layout} onChange={setLayout} fileName={name} />
        {error && <ErrorBox>{error}</ErrorBox>}
        {confirmClose ? (
          <div className="map-editor-dialog__confirm" role="alert">
            <span>Закрыть редактор? Карта не сохранится.</span>
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmClose(false)}>
              Продолжить
            </button>
            <button type="button" className="btn btn--danger" onClick={onClose}>
              Закрыть
            </button>
          </div>
        ) : (
          <div className="form__actions">
            <button type="button" className="btn btn--ghost" onClick={requestClose}>
              Отмена
            </button>
            <button type="button" className="btn btn--primary" onClick={save} disabled={busy}>
              {busy ? "Сохранение…" : saveLabel}
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
