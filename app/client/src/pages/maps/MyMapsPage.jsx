import { useState } from "react";
import { Link } from "react-router-dom";
import { customMapsApi } from "../../api/maps.js";
import MapThumb from "../../components/MapThumb.jsx";
import MapEditorDialog from "../../components/MapEditorDialog.jsx";
import { Loader } from "../../components/common.jsx";
import { IconPlus } from "../../components/icons.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import { formatTimeControl } from "../../game/format.js";
import "../../styles/maps.css";

/** Пояснение в окне создания собственной карты. */
export const CUSTOM_MAP_HINT = "Своя карта доступна только в ваших турнирах. Изменить или удалить её после сохранения нельзя.";

/** /maps — собственные карты пользователя: их можно включать в набор своих турниров. */
export default function MyMapsPage() {
  const { data, loading, error, setData } = useRequest(customMapsApi.mine, []);
  // Открытое окно: {name, layout} — начальные значения (пустые — новая карта, иначе копия).
  const [dialog, setDialog] = useState(null);

  const save = async ({ name, layout }) => {
    const map = await customMapsApi.create(name, layout);
    setData((maps) => [...(maps ?? []), map].sort((a, b) => a.size - b.size || a.name.localeCompare(b.name)));
  };

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1>Мои карты</h1>
          <p className="muted">
            Собственные карты можно включать в набор карт своих <Link to="/tournaments">турниров</Link>. Сохранённая карта не
            меняется: чтобы поправить её, создайте копию.
          </p>
        </div>
        <button className="btn btn--primary" onClick={() => setDialog({})}>
          <IconPlus /> Создать карту
        </button>
      </div>
      <Loader loading={loading} error={error}>
        {data && !data.length && (
          <div className="card empty">
            <p>У вас пока нет своих карт.</p>
            <button className="btn btn--dark" onClick={() => setDialog({})}>
              Создать первую карту
            </button>
          </div>
        )}
        {data?.length > 0 && (
          <div className="map-grid">
            {data.map((m) => (
              <div key={m.id} className="map-card map-card--static">
                <MapThumb layout={m.layout} />
                <span className="map-card__name">{m.name}</span>
                <span className="map-card__meta">
                  {m.size}×{m.size} · {formatTimeControl(m.initial_time, m.increment)}
                </span>
                <div className="map-card__actions">
                  <button className="btn btn--dark btn--sm" onClick={() => setDialog({ name: `${m.name} (копия)`.slice(0, 64), layout: m.layout })}>
                    Копия в редакторе
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Loader>
      {dialog && (
        <MapEditorDialog
          title={dialog.layout ? "Копия карты" : "Новая карта"}
          hint={CUSTOM_MAP_HINT}
          initialName={dialog.name ?? ""}
          initialLayout={dialog.layout ?? null}
          onSave={save}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
