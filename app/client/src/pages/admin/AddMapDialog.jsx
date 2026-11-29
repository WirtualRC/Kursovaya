import { useCallback, useEffect, useState } from "react";
import { adminApi } from "../../api/admin.js";
import MapEditor from "../../components/MapEditor.jsx";
import MapThumb from "../../components/MapThumb.jsx";
import { Modal } from "../../components/Modal.jsx";
import { ErrorBox } from "../../components/common.jsx";
import { emptyLayout } from "../../game/layoutEdit.js";

/** Схема похожа на правильную — можно показать миниатюру; точную проверку делает сервер (условие 11). */
const previewable = (layout) =>
  layout && Number.isInteger(layout.size) && Array.isArray(layout.walls) && Array.isArray(layout.pieces) && layout.walls.length === layout.size;

/** Источник схемы: JSON-файл. onChange(layout | null, предлагаемое название). */
function JsonFileSource({ onChange }) {
  const [fileError, setFileError] = useState(null);

  const readFile = async (e) => {
    onChange(null);
    setFileError(null);
    const file = e.target.files[0];
    if (!file) return;
    try {
      onChange(JSON.parse(await file.text()), file.name.replace(/\.json$/i, ""));
    } catch {
      setFileError("Файл не является корректным JSON");
    }
  };

  return (
    <>
      <label className="field">
        <span>Файл схемы поля (JSON)</span>
        <input className="input" type="file" accept=".json,application/json" onChange={readFile} />
      </label>
      <p className="hint">
        Формат: {"{"}"size": n, "walls": [[маска стен клетки: 1 верх, 2 право, 4 низ, 8 лево]], "pieces": [{"{"}"cell": [r, c], "color":
        "blue", "kind": "cross"{"}"}]{"}"}.
      </p>
      {fileError && <ErrorBox>{fileError}</ErrorBox>}
    </>
  );
}

/** Источник схемы: визуальный редактор (тот же, что у организаторов турниров). */
function EditorSource({ layout, onChange }) {
  const [initial] = useState(() => layout ?? emptyLayout(12));
  // Пустое поле — уже допустимая схема: сообщаем её сразу, чтобы кнопка «Добавить» была доступна.
  useEffect(() => {
    if (!layout) onChange(initial);
  }, [layout, initial, onChange]);
  return <MapEditor value={layout ?? initial} onChange={(next) => onChange(next)} />;
}

/**
 * Способы получить схему поля. Чтобы добавить новый (например, визуальный редактор), допишите элемент:
 * Component получает {layout, onChange(layout | null, name?)}. При одном способе переключатель не показывается.
 */
const SOURCES = [
  { id: "editor", label: "В редакторе", Component: EditorSource },
  { id: "file", label: "Из файла", Component: JsonFileSource },
];

/** Окно добавления карты пула: название и схема поля из выбранного источника. */
export default function AddMapDialog({ onClose, onAdded }) {
  const [sourceId, setSourceId] = useState(SOURCES[0].id);
  const [name, setName] = useState("");
  const [layout, setLayout] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const source = SOURCES.find((s) => s.id === sourceId);

  const changeLayout = useCallback((next, suggestedName) => {
    setLayout(next);
    setError(null);
    if (suggestedName) setName((n) => n || suggestedName);
  }, []);

  const changeSource = (id) => {
    setSourceId(id);
    setLayout(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!layout) return setError("Задайте схему поля");
    setBusy(true);
    setError(null);
    try {
      const map = await adminApi.addMap(name.trim(), layout);
      onAdded(map);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Добавить карту пула" onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Название</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={64} required />
        </label>
        {SOURCES.length > 1 && (
          <div className="segmented" role="radiogroup" aria-label="Способ задать схему">
            {SOURCES.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === sourceId}
                className={"segmented__item" + (s.id === sourceId ? " segmented__item--on" : "")}
                onClick={() => changeSource(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
        <source.Component layout={layout} onChange={changeLayout} />
        {sourceId !== "editor" && previewable(layout) && (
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
