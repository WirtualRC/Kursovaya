import { Link, useNavigate } from "react-router-dom";
import { gamesApi } from "../api/index.js";
import { Loader, PlayerTag } from "../components/common.jsx";
import { IconEye } from "../components/icons.jsx";
import { useRequest } from "../hooks/useRequest.js";
import { mapLabel } from "../game/labels.js";

const POLL_MS = 5000;

/** /watch — идущие партии (список обновляется каждые 5 секунд). */
export default function WatchPage() {
  const { data, loading, error } = useRequest(gamesApi.live, [], { pollMs: POLL_MS });
  const navigate = useNavigate();

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1>Смотреть</h1>
          <p className="muted">Идущие партии. Наблюдатель видит поле и запись, но не вмешивается в игру.</p>
        </div>
      </div>
      <Loader loading={loading} error={error}>
        {data?.length === 0 ? (
          <div className="empty card">Сейчас никто не играет.</div>
        ) : (
          <table className="table table--click">
            <thead>
              <tr>
                <th>Синие</th>
                <th>Красные</th>
                <th>Карта</th>
                <th className="num">Серия</th>
                <th>Турнир</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.map((g) => (
                <tr key={g.id} onClick={(e) => !e.target.closest("a") && navigate(`/game/${g.id}`)}>
                  <td>
                    <PlayerTag color="blue" user={g.blue} />
                  </td>
                  <td>
                    <PlayerTag color="red" user={g.red} />
                  </td>
                  <td>{mapLabel(g.map)}</td>
                  <td className="num">{g.series}</td>
                  <td>{g.tournament ? <Link to={`/tournaments/${g.tournament.id}`}>{g.tournament.name}</Link> : <span className="muted">—</span>}</td>
                  <td className="actions-cell">
                    <Link className="btn btn--dark btn--sm" to={`/game/${g.id}`}>
                      <IconEye /> Смотреть
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
    </div>
  );
}
