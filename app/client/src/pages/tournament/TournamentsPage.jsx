import { Link, useSearchParams } from "react-router-dom";
import { tournamentsApi } from "../../api/index.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { loginPath } from "../../auth/guards.jsx";
import { Loader, Tabs } from "../../components/common.jsx";
import { IconPlus } from "../../components/icons.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import TournamentTable from "./TournamentTable.jsx";
import "../../styles/maps.css";

const FILTERS = [
  { id: "registration", label: "Регистрация" },
  { id: "in_progress", label: "Идут" },
  { id: "finished", label: "Завершены" },
  { id: "cancelled", label: "Отменены" },
  { id: "all", label: "Все" },
];

/** /tournaments — список турниров с фильтром по статусу (?status=…). */
export default function TournamentsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = FILTERS.some((f) => f.id === params.get("status")) ? params.get("status") : "registration";
  const { data, loading, error } = useRequest(() => tournamentsApi.list(status === "all" ? undefined : status), [status]);

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1>Турниры</h1>
          <p className="muted">Круговая система: каждый участник играет с каждым один раз.</p>
        </div>
        {user ? (
          <div className="maps-head__actions">
            <Link className="btn btn--dark" to="/maps">
              Мои карты
            </Link>
            <Link className="btn btn--primary" to="/tournaments/new">
              <IconPlus /> Создать турнир
            </Link>
          </div>
        ) : (
          <Link className="btn btn--dark" to={loginPath("/tournaments/new")}>
            Войдите, чтобы создать турнир
          </Link>
        )}
      </div>
      <Tabs items={FILTERS} value={status} onChange={(id) => setParams({ status: id }, { replace: true })} />
      <Loader loading={loading} error={error}>
        {data && <TournamentTable items={data} />}
      </Loader>
    </div>
  );
}
