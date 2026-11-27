import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext.jsx";
import Loading from "../components/Loading.jsx";

/** Маршруты только для вошедших: гостя отправляем на вход и запоминаем, куда он шёл. */
export function RequireAuth() {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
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
  // После входа — туда, куда гость шёл до входа, иначе к игре.
  if (user) return <Navigate to={location.state?.from ?? "/play"} replace />;
  return <Outlet />;
}
