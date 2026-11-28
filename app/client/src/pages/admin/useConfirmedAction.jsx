import { useState } from "react";
import { Confirm } from "../../components/Modal.jsx";
import { ErrorBox } from "../../components/common.jsx";
import { useToast } from "../../hooks/useToast.js";

/**
 * Действие администратора с подтверждением: ask({title, text, action, danger, run, done}) открывает окно,
 * «ОК» выполняет run() (промис), затем onDone (обычно перезагрузка таблицы) и короткое сообщение done.
 * Возвращает ask и элементы для вывода: dialog (окно подтверждения) и status (ошибка или сообщение).
 */
export function useConfirmedAction(onDone) {
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [toast, showToast] = useToast();

  const ask = (action) => {
    setError(null);
    setPending(action);
  };

  const confirm = async () => {
    setBusy(true);
    try {
      await pending.run();
      if (pending.done) showToast(pending.done);
      onDone?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const dialog = pending && (
    <Confirm
      title={pending.title}
      text={pending.text}
      action={pending.action}
      danger={pending.danger}
      busy={busy}
      onOk={confirm}
      onCancel={() => setPending(null)}
    />
  );

  const status = error ? (
    <ErrorBox>{error}</ErrorBox>
  ) : (
    toast && (
      <div className="ok-box adm-toast" key={toast.id} role="status">
        {toast.text}
      </div>
    )
  );

  return { ask, dialog, status, showToast };
}
