import { useEffect, useState } from "react";
import { adminApi } from "../../api/index.js";
import { useAuth } from "../../auth/AuthContext.jsx";
import { Confirm } from "../../components/Modal.jsx";
import { Badge, ErrorBox, Loader, UserLink } from "../../components/common.jsx";
import { useRequest } from "../../hooks/useRequest.js";

const SEARCH_DELAY_MS = 300;

/** Пользователи: поиск по имени и адресу, блокировка и разблокировка. */
export default function UsersTab() {
  const { user: me } = useAuth();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [confirm, setConfirm] = useState(null); // пользователь, которого блокируем
  const [error, setError] = useState(null);

  // Запрос уходит, когда пользователь перестал печатать.
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const { data, loading, error: loadError, reload } = useRequest(() => adminApi.users(q), [q]);

  const run = async (action, id) => {
    setError(null);
    try {
      await action(id);
      await reload();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div>
      <div className="toolbar">
        <input className="input" type="search" placeholder="Поиск по имени или адресу" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <Loader loading={loading && !data} error={loadError}>
        {data?.length === 0 ? (
          <div className="empty card">Никого не найдено.</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Имя</th>
                <th>Адрес</th>
                <th>Роль</th>
                <th className="num">Рейтинг</th>
                <th className="num">Партий</th>
                <th>Статус</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data?.map((u) => (
                <tr key={u.id}>
                  <td>
                    <UserLink user={u} />
                  </td>
                  <td className="muted">{u.email}</td>
                  <td>{u.role === "admin" ? "администратор" : "игрок"}</td>
                  <td className="num">{u.rating}</td>
                  <td className="num">{u.games}</td>
                  <td>{u.blocked ? <Badge kind="cancelled">заблокирован</Badge> : <Badge kind="ok">активен</Badge>}</td>
                  <td className="actions-cell">
                    {u.id !== me?.id &&
                      (u.blocked ? (
                        <button className="btn btn--dark btn--sm" onClick={() => run(adminApi.unblock, u.id)}>
                          Разблокировать
                        </button>
                      ) : (
                        <button className="btn btn--dark btn--sm" onClick={() => setConfirm(u)}>
                          Заблокировать
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
      {confirm && (
        <Confirm
          title="Заблокировать пользователя?"
          text={`${confirm.username} не сможет входить в систему, пока его не разблокируют.`}
          action="Заблокировать"
          danger
          onCancel={() => setConfirm(null)}
          onOk={() => {
            run(adminApi.block, confirm.id);
            setConfirm(null);
          }}
        />
      )}
    </div>
  );
}
