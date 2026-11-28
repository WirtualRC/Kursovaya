import { memo, useEffect, useMemo, useRef, useState } from "react";
import { mapsApi } from "../api/index.js";
import { customMapsApi } from "../api/maps.js";
import { useRequest } from "../hooks/useRequest.js";
import { LETTERS, wallPath } from "../game/cells.js";
import { formatTimeControl } from "../game/format.js";
import {
  clearWalls,
  cornersConnected,
  edgeKey,
  edgeSegment,
  emptyLayout,
  hasWall,
  layoutToJson,
  nearestEdge,
  parseLayout,
  toggleWall,
  wallCount,
} from "../game/layoutEdit.js";
import { Piece } from "./Board.jsx";
import { ErrorBox } from "./common.jsx";
import "./Board.css";
import "../styles/maps.css";

// Сколько последних изменений можно отменить.
const HISTORY_LIMIT = 200;
const MARGIN = 0.75; // место под координаты слева и снизу
const PAD = 0.12;

/** Неизменная часть поля: клетки, сетка и координаты — пересчитываются только при смене размера. */
const Grid = memo(function Grid({ n }) {
  const { dark, grid } = useMemo(() => {
    let dark = "";
    let grid = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if ((r + c) % 2) dark += `M${c} ${r}h1v1h-1z`;
    for (let i = 1; i < n; i++) grid += `M${i} 0V${n}M0 ${i}H${n}`;
    return { dark, grid };
  }, [n]);
  const coords = [];
  for (let i = 0; i < n; i++)
    coords.push(
      <text key={"r" + i} className="coord" x={-MARGIN / 2} y={i + 0.5}>
        {i + 1}
      </text>,
      <text key={"c" + i} className="coord" x={i + 0.5} y={n + MARGIN / 2}>
        {LETTERS[i]}
      </text>,
    );
  return (
    <>
      <rect className="cell--light" x={0} y={0} width={n} height={n} />
      <path className="cell--dark" d={dark} />
      <path className="grid" d={grid} />
      <g>{coords}</g>
    </>
  );
});

/** Поле редактора: стены ставятся и убираются щелчком у стороны клетки, отрезок под курсором подсвечен. */
function EditorField({ layout, onToggle }) {
  const n = layout.size;
  const [hover, setHover] = useState(null);
  const walls = useMemo(() => wallPath(layout.walls), [layout.walls]);

  // Координаты курсора в клетках: прозрачный прямоугольник точно накрывает поле n×n.
  const edgeAt = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    return nearestEdge(n, ((e.clientX - box.left) / box.width) * n, ((e.clientY - box.top) / box.height) * n);
  };
  const onMove = (e) => {
    const edge = edgeAt(e);
    // Пока курсор у той же стены, состояние не меняется и поле не перерисовывается.
    setHover((h) => (h === edge || (h && edge && edgeKey(h) === edgeKey(edge)) ? h : edge));
  };
  const onClick = (e) => {
    const edge = edgeAt(e);
    setHover(edge);
    if (edge) onToggle(edge);
  };

  let highlight = null;
  if (hover && hover.r < n && hover.c < n) {
    const [x1, y1, x2, y2] = edgeSegment(hover);
    const remove = hasWall(layout.walls, hover);
    highlight = (
      <line className={`map-editor__hover map-editor__hover--${remove ? "remove" : "add"}`} x1={x1} y1={y1} x2={x2} y2={y2} />
    );
  }

  return (
    <svg
      className="board map-editor__field"
      viewBox={`${-MARGIN} ${-PAD} ${n + MARGIN + PAD} ${n + MARGIN + PAD}`}
      aria-label={`Редактор поля ${n}×${n}`}
    >
      <Grid n={n} />
      <path className="wall" d={walls} />
      <rect className="border" x={0} y={0} width={n} height={n} />
      <g className="map-editor__pieces">
        {layout.pieces.map(({ cell: [r, c], color, kind }) => (
          <Piece key={`${r},${c}`} color={color} kind={kind} r={r} c={c} />
        ))}
      </g>
      {highlight}
      <rect
        className="map-editor__hit"
        x={0}
        y={0}
        width={n}
        height={n}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onClick={onClick}
      />
    </svg>
  );
}

/** Имя скачиваемого файла: без символов, запрещённых в именах файлов. */
function downloadName(name, n) {
  const base = (name || "").trim().replace(/[\\/:*?"<>|]+/g, "_") || `карта-${n}x${n}`;
  return base + ".json";
}

function download(layout, name) {
  const url = URL.createObjectURL(new Blob([layoutToJson(layout)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = downloadName(name, layout.size);
  a.click();
  // Ссылку освобождаем после того, как браузер начал скачивание.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Отмена по Ctrl+Z, если фокус не в поле ввода (там Ctrl+Z отменяет набор текста). */
function useUndoKey(undo) {
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ" && !e.shiftKey && !["INPUT", "TEXTAREA", "SELECT"].includes(tag)) {
        e.preventDefault();
        undoRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/**
 * Визуальный редактор схемы поля (Layout из app/API.md).
 * value — текущая схема, onChange(layout) — новая схема после любого изменения;
 * fileName — имя для «Скачать JSON» (обычно название карты).
 * История для «Отменить» хранится внутри редактора.
 */
export default function MapEditor({ value, onChange, fileName = "" }) {
  const sizes = useRequest(mapsApi.sizes, []);
  const sizeList = useMemo(() => (sizes.data ?? []).map((s) => s.size), [sizes.data]);
  const [history, setHistory] = useState([]);
  const [removal, setRemoval] = useState(0.5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const fileInput = useRef(null);
  const n = value.size;

  const change = (next) => {
    setHistory((h) => [...h.slice(-(HISTORY_LIMIT - 1)), value]);
    setError(null);
    onChange(next);
  };
  const undo = () => {
    if (!history.length) return;
    onChange(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
    setError(null);
  };
  useUndoKey(undo);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const { layout } = await customMapsApi.generate(n, removal);
      change(layout);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const load = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // тот же файл можно выбрать повторно
    if (!file) return;
    try {
      change(parseLayout(await file.text(), sizeList));
    } catch (err) {
      setError(`Файл «${file.name}» не подходит: ${err.message}`);
    }
  };

  const { count, max } = useMemo(() => wallCount(value.walls), [value.walls]);
  const connected = useMemo(() => cornersConnected(value), [value]);
  const sizeOptions = sizes.data ?? [{ size: n }];

  return (
    <div className="map-editor">
      <div className="map-editor__board">
        <EditorField layout={value} onToggle={(edge) => change(toggleWall(value, edge))} />
      </div>

      <div className="map-editor__panel">
        <label className="field">
          <span>Размер поля</span>
          <select className="input" value={n} onChange={(e) => change(emptyLayout(Number(e.target.value)))}>
            {sizeOptions.map((s) => (
              <option key={s.size} value={s.size}>
                {s.size}×{s.size}
                {s.initial_time != null ? ` · ${formatTimeControl(s.initial_time, s.increment)}` : ""}
              </option>
            ))}
          </select>
        </label>

        <div className="field">
          <span>Случайная схема</span>
          <input
            className="map-editor__range"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={removal}
            onChange={(e) => setRemoval(Number(e.target.value))}
            aria-label="Доля убираемых стен"
            aria-valuetext={`убрать ${Math.round(removal * 100)}% стен лабиринта`}
          />
          <div className="map-editor__range-labels">
            <span>много стен</span>
            <span>мало стен</span>
          </div>
          <button type="button" className="btn btn--dark btn--sm" onClick={generate} disabled={busy}>
            {busy ? "Генерация…" : "Сгенерировать"}
          </button>
        </div>

        <div className="map-editor__buttons">
          <button type="button" className="btn btn--dark btn--sm" onClick={undo} disabled={!history.length} title="Ctrl+Z">
            Отменить
          </button>
          <button type="button" className="btn btn--dark btn--sm" onClick={() => change(clearWalls(value))} disabled={!count}>
            Очистить
          </button>
          <button type="button" className="btn btn--dark btn--sm" onClick={() => fileInput.current?.click()} disabled={!sizeList.length}>
            Загрузить JSON
          </button>
          <button type="button" className="btn btn--dark btn--sm" onClick={() => download(value, fileName)}>
            Скачать JSON
          </button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={load} />
        </div>

        <p className="map-editor__info muted">
          Внутренних стен: {count} из {max}
        </p>
        {!connected && (
          <div className="map-editor__warn" role="status">
            Стартовые углы не связаны: из угла синих нельзя пройти в угол красных. Играть на такой карте можно, но соперники
            не встретятся.
          </div>
        )}
        {(error || sizes.error) && <ErrorBox>{error ?? sizes.error.message}</ErrorBox>}
        <p className="map-editor__help muted">
          Щёлкните в клетке рядом с её стороной, чтобы поставить или убрать стену. Граница поля и стартовые крестики не меняются.
        </p>
      </div>
    </div>
  );
}
