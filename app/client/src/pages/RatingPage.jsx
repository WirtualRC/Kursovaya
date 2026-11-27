import { usersApi } from "../api/index.js";
import { Loader, Pager, UserLink } from "../components/common.jsx";
import { useAuth } from "../auth/AuthContext.jsx";
import { useOffset } from "../hooks/useOffset.js";
import { useRequest } from "../hooks/useRequest.js";

const LIMIT = 50;

/** /rating — общая таблица рейтинга по системе Эло. */
export default function RatingPage() {
  const { user } = useAuth();
  const [offset, setOffset] = useOffset();
  const { data, loading, error } = useRequest(() => usersApi.rating(LIMIT, offset), [offset]);

  return (
    <div className="page page--narrow">
      <div className="page__head">
        <div>
          <h1>Рейтинг</h1>
          <p className="muted">Начальный рейтинг — 1500. Рейтинг меняется после каждой партии по системе Эло.</p>
        </div>
      </div>
      <Loader loading={loading} error={error}>
        {data?.items.length === 0 ? (
          <div className="empty card">Пока нет игроков.</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th className="num">Место</th>
                <th>Игрок</th>
                <th className="num">Рейтинг</th>
                <th className="num">Партий</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((row) => (
                <tr key={row.id} className={row.id === user?.id ? "row--me" : undefined}>
                  <td className="num">{row.place}</td>
                  <td>
                    <UserLink user={row} />
                  </td>
                  <td className="num">
                    <b>{row.rating}</b>
                  </td>
                  <td className="num">{row.games}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && <Pager total={data.total} limit={LIMIT} offset={offset} onChange={setOffset} />}
      </Loader>
    </div>
  );
}
