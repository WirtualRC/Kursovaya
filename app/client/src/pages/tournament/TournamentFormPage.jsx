import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { mapsApi, tournamentsApi } from "../../api/index.js";
import { customMapsApi } from "../../api/maps.js";
import MapThumb from "../../components/MapThumb.jsx";
import MapEditorDialog from "../../components/MapEditorDialog.jsx";
import { ErrorBox, Loader } from "../../components/common.jsx";
import { IconCheck, IconPlus } from "../../components/icons.jsx";
import { CUSTOM_MAP_HINT } from "../maps/MyMapsPage.jsx";
import "../../styles/maps.css";
import { useRequest } from "../../hooks/useRequest.js";
import { formatTimeControl, isoToLocalInput, localInputToIso } from "../../game/format.js";

const EMPTY = { name: "", description: "", starts_at: "", min_players: 4, max_players: 8, map_ids: [], random_map_size: "" };

/** Поля формы из данных турнира (для изменения). */
function fromTournament(t) {
  return {
    name: t.name,
    description: t.description ?? "",
    starts_at: isoToLocalInput(t.starts_at),
    min_players: t.min_players,
    max_players: t.max_players,
    map_ids: t.maps.map((m) => m.id),
    random_map_size: t.random_map_size ?? "",
  };
}

/** Проверка формы до отправки; окончательно поля проверяет сервер. */
function validate(f) {
  if (!f.name.trim()) return "Укажите название турнира";
  if (!localInputToIso(f.starts_at)) return "Укажите время начала";
  const min = Number(f.min_players);
  const max = Number(f.max_players);
  if (!(min >= 4 && max <= 16 && min <= max)) return "Число участников: от 4 до 16, минимум не больше максимума";
  if (!f.map_ids.length) return "Выберите хотя бы одну карту";
  return null;
}

/** Карты пула и собственные карты — две группы; у изменяемого турнира в наборе могут быть
 *  уже отключённые карты пула, их тоже показываем, чтобы выбор не потерялся. */
function splitMaps(pool, mine, tournamentMaps) {
  const missing = (list) => (m) => !list.some((x) => x.id === m.id);
  return {
    pool: [...pool, ...tournamentMaps.filter((m) => m.kind !== "custom").filter(missing(pool))],
    mine: [...mine, ...tournamentMaps.filter((m) => m.kind === "custom").filter(missing(mine))],
  };
}

function MapPicker({ maps, selected, onToggle, empty }) {
  if (!maps.length) return <p className="muted hint-text">{empty}</p>;
  return (
    <div className="map-grid map-grid--small">
      {maps.map((m) => {
        const on = selected.includes(m.id);
        return (
          <label key={m.id} className={"map-card map-card--check" + (on ? " map-card--selected" : "")}>
            <input className="visually-hidden" type="checkbox" checked={on} onChange={() => onToggle(m.id)} aria-label={m.name} />
            {on && (
              <span className="map-card__check">
                <IconCheck />
              </span>
            )}
            <MapThumb layout={m.layout} />
            <span className="map-card__name">{m.name}</span>
            <span className="map-card__meta">
              {m.size}×{m.size} · {formatTimeControl(m.initial_time, m.increment)}
            </span>
          </label>
        );
      })}
    </div>
  );
}

function TournamentForm({ initial, tournament, maps, myMaps, onMapCreated, sizes }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(initial);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const toggleMap = (id) =>
    setForm((f) => ({ ...f, map_ids: f.map_ids.includes(id) ? f.map_ids.filter((x) => x !== id) : [...f.map_ids, id] }));

  const groups = splitMaps(maps, myMaps, tournament?.maps ?? []);

  // Новая своя карта сразу попадает в список и в набор турнира.
  const createMap = async ({ name, layout }) => {
    const map = await customMapsApi.create(name, layout);
    onMapCreated(map);
    setForm((f) => ({ ...f, map_ids: [...f.map_ids, map.id] }));
  };

  const submit = async (e) => {
    e.preventDefault();
    const problem = validate(form);
    if (problem) return setError(problem);
    setError(null);
    setBusy(true);
    const data = {
      name: form.name.trim(),
      description: form.description.trim(),
      starts_at: localInputToIso(form.starts_at),
      min_players: Number(form.min_players),
      max_players: Number(form.max_players),
      map_ids: form.map_ids,
      random_map_size: form.random_map_size === "" ? null : Number(form.random_map_size),
    };
    try {
      let id = tournament?.id;
      if (tournament) await tournamentsApi.update(id, data);
      else ({ id } = await tournamentsApi.create(data));
      navigate(`/tournaments/${id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <>
      <form className="form card" onSubmit={submit}>
        <label className="field">
          <span>Название</span>
          <input className="input" value={form.name} onChange={set("name")} maxLength={100} required />
        </label>
        <label className="field">
          <span>Описание</span>
          <textarea className="input" rows={3} value={form.description} onChange={set("description")} maxLength={2000} />
        </label>
        <div className="form__row">
          <label className="field">
            <span>Время начала</span>
            <input className="input" type="datetime-local" value={form.starts_at} onChange={set("starts_at")} required />
          </label>
          <label className="field">
            <span>Мин. участников</span>
            <input className="input" type="number" min={4} max={16} value={form.min_players} onChange={set("min_players")} required />
          </label>
          <label className="field">
            <span>Макс. участников</span>
            <input className="input" type="number" min={4} max={16} value={form.max_players} onChange={set("max_players")} required />
          </label>
        </div>
        <div className="field">
          <span>Набор карт</span>
          <div className="map-group">
            <div className="map-group__head">
              <span className="map-group__title">Карты пула</span>
            </div>
            <MapPicker maps={groups.pool} selected={form.map_ids} onToggle={toggleMap} empty="В пуле нет активных карт." />
          </div>
          <div className="map-group">
            <div className="map-group__head">
              <span className="map-group__title">Мои карты</span>
              <span className="map-group__links">
                <Link to="/maps" target="_blank">
                  все мои карты
                </Link>
                <button type="button" className="btn btn--dark btn--sm" onClick={() => setEditorOpen(true)}>
                  <IconPlus /> Создать свою карту
                </button>
              </span>
            </div>
            <p className="muted hint-text">Свои карты доступны только в ваших турнирах; участники увидят их с пометкой «карта организатора».</p>
            <MapPicker maps={groups.mine} selected={form.map_ids} onToggle={toggleMap} empty="Своих карт пока нет." />
          </div>
        </div>
        <label className="field field--inline">
          <span>Размер поля случайных карт</span>
          <select className="input" value={form.random_map_size} onChange={set("random_map_size")}>
            <option value="">без случайных карт</option>
            {sizes.map((s) => (
              <option key={s.size} value={s.size}>
                {s.size}×{s.size} ({formatTimeControl(s.initial_time, s.increment)})
              </option>
            ))}
          </select>
        </label>
        {error && <ErrorBox>{error}</ErrorBox>}
        <div className="form__actions">
          <Link className="btn btn--ghost" to={tournament ? `/tournaments/${tournament.id}` : "/tournaments"}>
            Отмена
          </Link>
          <button className="btn btn--primary" disabled={busy}>
            {tournament ? "Сохранить" : "Создать турнир"}
          </button>
        </div>
      </form>
      {/* Окно — вне <form>: иначе Enter в нём отправил бы форму турнира. */}
      {editorOpen && (
        <MapEditorDialog title="Новая своя карта" hint={CUSTOM_MAP_HINT} onSave={createMap} onClose={() => setEditorOpen(false)} />
      )}
    </>
  );
}

/** /tournaments/new и /tournaments/:id/edit — создание и изменение турнира. */
export default function TournamentFormPage() {
  const { id } = useParams();
  const maps = useRequest(mapsApi.pool, []);
  const myMaps = useRequest(customMapsApi.mine, []);
  const sizes = useRequest(mapsApi.sizes, []);
  const tournament = useRequest(() => tournamentsApi.get(id), [id], { enabled: Boolean(id) });
  const [initial, setInitial] = useState(id ? null : EMPTY);

  useEffect(() => {
    if (tournament.data) setInitial(fromTournament(tournament.data));
  }, [tournament.data]);

  const loading = maps.loading || myMaps.loading || sizes.loading || (id && tournament.loading) || !initial;
  const t = tournament.data;
  const error = maps.error || myMaps.error || sizes.error || tournament.error;

  return (
    <div className="page page--narrow">
      <h1>{id ? "Изменение турнира" : "Новый турнир"}</h1>
      <Loader loading={loading && !tournament.error} error={error} notFound="Турнир не найден">
        {t && !t.can_edit ? (
          <div className="card">
            <p>Изменить турнир может только организатор до начала турнира.</p>
            <Link to={`/tournaments/${t.id}`}>К турниру</Link>
          </div>
        ) : (
          initial && (
            <TournamentForm
              initial={initial}
              tournament={t}
              maps={maps.data ?? []}
              myMaps={myMaps.data ?? []}
              onMapCreated={(map) => myMaps.setData((list) => [...(list ?? []), map])}
              sizes={sizes.data ?? []}
            />
          )
        )}
      </Loader>
    </div>
  );
}
