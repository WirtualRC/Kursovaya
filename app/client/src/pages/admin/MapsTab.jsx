import { useState } from "react";
import { adminApi } from "../../api/index.js";
import MapThumb from "../../components/MapThumb.jsx";
import { Modal } from "../../components/Modal.jsx";
import { Badge, ErrorBox, Loader } from "../../components/common.jsx";
import { IconPlus } from "../../components/icons.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { formatTimeControl } from "../../game/format.js";

/** Окно добавления карты: название и JSON-файл схемы поля. Схему проверяет сервер (условие 11). */
function AddMapDialog({ onClose, onAdded }) {
  const [name, setName] = useState("");
  const [layout, setLayout] = useState(null);
  const [fileError, setFileError] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const readFile = async (e) => {
    setLayout(null);
    setFileError(null);
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      setLayout(data);
      if (!name && file.name) setName(file.name.replace(/\.json$/i, ""));
    } catch {
      setFileError("Файл не является корректным JSON");
    }
  };

  // Предпросмотр — только если схема похожа на правильную; точную проверку делает сервер.
  const previewable = layout && Number.isInteger(layout.size) && Array.isArray(layout.walls) && Array.isArray(layout.pieces) && layout.walls.length === layout.size;

  const submit = async (e) => {
    e.preventDefault();
    if (!layout) return setError("Выберите файл схемы поля");
    setBusy(true);
    setError(null);
    try {
      await adminApi.addMap(name.trim(), layout);
      onAdded();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Добавить карту" onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Название</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={64} required />
        </label>
        <label className="field">
          <span>Файл схемы поля (JSON)</span>
          <input className="input" type="file" accept=".json,application/json" onChange={readFile} />
        </label>
        <p className="hint">
          Формат: {"{"}"size": n, "walls": [[маска стен клетки: 1 верх, 2 право, 4 низ, 8 лево]], "pieces": [{"{"}"cell": [r, c], "color":
          "blue", "kind": "cross"{"}"}]{"}"}.
        </p>
        {fileError && <ErrorBox>{fileError}</ErrorBox>}
        {previewable && (
          <div className="map-preview">
            <MapThumb layout={layout} />
          </div>
        )}
        {error && <ErrorBox>{error}</ErrorBox>}
        <div className="modal__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Отмена
          </button>
          <button className="btn btn--primary" disabled={busy || !layout}>
            Добавить
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Карты пула: миниатюры, включение и отключение, добавление из файла. */
export default function MapsTab() {
  const { data, loading, error: loadError, reload } = useRequest(adminApi.maps, []);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState(null);

  const toggle = async (m) => {
    setError(null);
    try {
      await (m.active ? adminApi.disableMap(m.id) : adminApi.enableMap(m.id));
      await reload();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div>
      <div className="toolbar">
        <button className="btn btn--primary" onClick={() => setAdding(true)}>
          <IconPlus /> Добавить карту
        </button>
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <Loader loading={loading && !data} error={loadError}>
        {data?.length === 0 ? (
          <div className="empty card">В пуле нет карт.</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Схема</th>
                <th>Название</th>
                <th className="num">Размер</th>
                <th>Контроль времени</th>
                <th className="num">Партий</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.map((m) => (
                <tr key={m.id} className={m.active ? undefined : "row--off"}>
                  <td className="thumb-cell">
                    <MapThumb layout={m.layout} />
                  </td>
                  <td>
                    <b>{m.name}</b>
                  </td>
                  <td className="num">
                    {m.size}×{m.size}
                  </td>
                  <td>{formatTimeControl(m.initial_time, m.increment)}</td>
                  <td className="num">{m.games}</td>
                  <td>{m.active ? <Badge kind="ok">активна</Badge> : <Badge kind="cancelled">отключена</Badge>}</td>
                  <td className="actions-cell">
                    <button className="btn btn--dark btn--sm" onClick={() => toggle(m)}>
                      {m.active ? "Отключить" : "Включить"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
      {adding && (
        <AddMapDialog
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </div>
  );
}
