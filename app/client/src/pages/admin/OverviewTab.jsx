import { useState } from "react";
import { adminApi, tournamentsApi } from "../../api/index.js";
import { Confirm } from "../../components/Modal.jsx";
import { ErrorBox, Loader, Stat as BaseStat } from "../../components/common.jsx";
import { useRequest } from "../../hooks/useRequest.js";
import TournamentTable from "../tournament/TournamentTable.jsx";

const Stat = (props) => <BaseStat className="card" {...props} />;

/** Турниры и статистика: счётчики системы и все турниры с возможностью отмены. */
export default function OverviewTab() {
  const stats = useRequest(adminApi.stats, []);
  const list = useRequest(adminApi.tournaments, []);
  const [confirm, setConfirm] = useState(null); // турнир, который отменяем
  const [error, setError] = useState(null);
  const s = stats.data;

  const cancel = async () => {
    const t = confirm;
    setConfirm(null);
    setError(null);
    try {
      await tournamentsApi.cancel(t.id);
      list.reload();
      stats.reload();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div>
      <Loader loading={stats.loading && !s} error={stats.error}>
        {s && (
          <div className="stats stats--wide">
            <Stat label="пользователей" value={s.users} />
            <Stat label="заблокировано" value={s.blocked_users} />
            <Stat label="партий сыграно" value={s.games_finished} />
            <Stat label="партий идёт" value={s.games_live} />
            <Stat label="карт в пуле" value={s.pool_maps} />
            <Stat label="турниров: регистрация" value={s.tournaments.registration} />
            <Stat label="турниров идёт" value={s.tournaments.in_progress} />
            <Stat label="турниров завершено" value={s.tournaments.finished} />
            <Stat label="турниров отменено" value={s.tournaments.cancelled} />
          </div>
        )}
      </Loader>

      <h2>Все турниры</h2>
      {error && <ErrorBox>{error}</ErrorBox>}
      <Loader loading={list.loading && !list.data} error={list.error}>
        {list.data && (
          <TournamentTable
            items={list.data}
            renderActions={(t) =>
              (t.status === "registration" || t.status === "in_progress") && (
                <button className="btn btn--dark btn--sm" onClick={() => setConfirm(t)}>
                  Отменить
                </button>
              )
            }
          />
        )}
      </Loader>

      {confirm && (
        <Confirm
          title="Отменить турнир?"
          text={`Турнир «${confirm.name}» получит статус «Отменён». Это действие нельзя отменить.`}
          action="Отменить турнир"
          danger
          onCancel={() => setConfirm(null)}
          onOk={cancel}
        />
      )}
    </div>
  );
}
