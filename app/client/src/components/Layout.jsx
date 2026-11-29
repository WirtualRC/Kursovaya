import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { loginPath } from "../auth/guards.jsx";
import { useSocket, useSocketEvent } from "../socket/SocketContext.jsx";
import { IconClose, IconLogout, IconWifiOff, PieceIcon } from "./icons.jsx";
import ChallengeLayer from "../challenges/ChallengeLayer.jsx";
import "../styles/home.css";

// auth — раздел только для вошедших: гостя пункт ведёт на вход с возвратом в этот раздел.
const MENU = [
  { to: "/play", label: "Играть", auth: true },
  { to: "/tournaments", label: "Турниры" },
  { to: "/rating", label: "Рейтинг" },
  { to: "/watch", label: "Смотреть" },
];

function Logo() {
  return (
    <Link to="/" className="logo">
      <PieceIcon color="blue" /> <PieceIcon color="red" kind="square" />
      <span>Вирусы</span>
    </Link>
  );
}

/** Вход и регистрация в меню гостя: после входа — обратно на текущую страницу. */
function GuestLinks() {
  const { pathname, search } = useLocation();
  const onAuthPage = pathname === "/login" || pathname === "/register";
  // На самих страницах входа и регистрации сохраняем уже заданный ?next.
  const to = (page) => (onAuthPage ? page + search : loginPath(pathname + search, page));
  return (
    <>
      <NavLink to={to("/login")}>Войти</NavLink>
      <Link className="btn btn--primary btn--sm" to={to("/register")}>
        Регистрация
      </Link>
    </>
  );
}

function TopBar() {
  const { user, ready, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const onLogout = async () => {
    await logout();
    navigate("/");
  };

  return (
    <header className="topbar">
      <Logo />
      <nav className="topnav">
        {MENU.map((m) =>
          !user && m.auth ? (
            <Link key={m.to} to={loginPath(m.to)}>
              {m.label}
            </Link>
          ) : (
            <NavLink key={m.to} to={m.to}>
              {m.label}
            </NavLink>
          ),
        )}
        {isAdmin && <NavLink to="/admin">Администрирование</NavLink>}
      </nav>
      <div className="me">
        {!ready ? null : user ? (
          <>
            <NavLink to={`/users/${encodeURIComponent(user.username)}`} className="me__name">
              <span className="avatar avatar--sm">{user.username[0].toUpperCase()}</span>
              {user.username}
            </NavLink>
            <button className="btn btn--ghost btn--sm" onClick={onLogout}>
              <IconLogout /> Выйти
            </button>
          </>
        ) : (
          <GuestLinks />
        )}
      </div>
    </header>
  );
}

/** Плашки под меню: нет связи с сервером; есть идущая партия (возврат после обрыва). */
function Banners() {
  const { user } = useAuth();
  const { lost } = useSocket();
  const { pathname } = useLocation();
  const gameId = user?.active_game_id;
  const inGame = gameId != null && pathname === `/game/${gameId}`;
  return (
    <>
      {lost && (
        <div className="banner banner--warn" role="status">
          <IconWifiOff /> Нет соединения с сервером. Переподключение…
        </div>
      )}
      {gameId != null && !inGame && (
        <div className="banner banner--game">
          <span>У вас идёт партия.</span>
          <Link className="btn btn--primary btn--sm" to={`/game/${gameId}`}>
            Вернуться в партию
          </Link>
        </div>
      )}
    </>
  );
}

/** Уведомления о начале тура турнира (событие tournament:round_started приходит на любой странице). */
function RoundNotices() {
  const [items, setItems] = useState([]);
  useSocketEvent("tournament:round_started", (data) => setItems((list) => [...list, { ...data, key: Date.now() + Math.random() }]));
  const close = (key) => setItems((list) => list.filter((i) => i.key !== key));
  if (!items.length) return null;
  return (
    <div className="notices">
      {items.map((n) => (
        <div key={n.key} className="notice" role="status">
          <button className="icon-btn notice__close" onClick={() => close(n.key)} aria-label="Закрыть">
            <IconClose />
          </button>
          <div className="notice__title">
            {n.tournament_name}: начался тур {n.round}
          </div>
          {n.game_id != null ? (
            <Link className="btn btn--primary btn--sm" to={`/game/${n.game_id}`} onClick={() => close(n.key)}>
              К партии
            </Link>
          ) : (
            <div className="muted">В этом туре вы свободны от игры.</div>
          )}
          <Link className="notice__link" to={`/tournaments/${n.tournament_id}`} onClick={() => close(n.key)}>
            Страница турнира
          </Link>
        </div>
      ))}
    </div>
  );
}

/** Общий каркас страниц: верхнее меню, плашки и содержимое маршрута. */
export default function Layout() {
  const { user, refresh } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  // Признак идущей партии (active_game_id) меняется на сервере — уточняем его при переходах.
  const loggedIn = Boolean(user);
  useEffect(() => {
    if (loggedIn) refresh();
  }, [pathname, loggedIn, refresh]);

  // Соперник найден — сразу в партию, с какой бы страницы ни ждал игрок.
  useSocketEvent("match:found", ({ game_id }) => navigate(`/game/${game_id}`));

  return (
    <div className="app">
      <TopBar />
      <Banners />
      <main className="main">
        <Outlet />
      </main>
      <RoundNotices />
      <ChallengeLayer />
    </div>
  );
}
