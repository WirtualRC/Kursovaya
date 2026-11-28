import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";
import Loading from "../components/Loading.jsx";

/** Адрес входа (или регистрации) с возвратом: после входа пользователь вернётся на next. */
export function loginPath(next, page = "/login") {
  return next && next !== "/" ? `${page}?next=${encodeURIComponent(next)}` : page;
}

/** Куда вернуться после входа: параметр next, если это путь внутри сайта, иначе — к игре.
 *  Внешние адреса («//host», «/\host», «https://…») не принимаем: ссылка на вход не должна уводить с сайта. */
export function nextPath(search) {
  const next = new URLSearchParams(search).get("next");
  return next && /^\/(?![/\\])/.test(next) ? next : "/play";
}

/** Маршруты только для вошедших: гостя отправляем на вход и запоминаем, куда он шёл. */
export function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to={loginPath(location.pathname + location.search)} replace />;
  return <Outlet />;
}

/** Администрирование — только для роли admin. */
export function RequireAdmin() {
  const { isAdmin } = useAuth();
  if (!isAdmin)
    return (
      <div className="page">
        <h1>Нет доступа</h1>
        <p className="muted">Этот раздел доступен только администратору.</p>
      </div>
    );
  return <Outlet />;
}

/** Вход и регистрация — только для гостя. */
export function GuestOnly() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  // После входа — туда, куда гость шёл до входа (?next=…), иначе к игре.
  if (user) return <Navigate to={nextPath(location.search)} replace />;
  return <Outlet />;
}
