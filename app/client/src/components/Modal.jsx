import { useEffect, useRef } from "react";
import { IconClose } from "./icons.jsx";

/** Модальное окно: закрывается по Esc, клику по фону и крестику. */
export function Modal({ title, children, onClose, wide = false }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && closeRef.current?.();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={"modal" + (wide ? " modal--wide" : "")} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal__head">
          <h2>{title}</h2>
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Закрыть">
              <IconClose />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

/** Подтверждение действия. danger — красная кнопка для необратимых действий. */
export function Confirm({ title, text, action, danger = false, busy = false, onOk, onCancel }) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="modal__text">{text}</p>
      <div className="modal__actions">
        <button className="btn btn--ghost" onClick={onCancel}>
          Отмена
        </button>
        <button className={`btn ${danger ? "btn--danger" : "btn--primary"}`} onClick={onOk} disabled={busy} autoFocus>
          {action}
        </button>
      </div>
    </Modal>
  );
}
