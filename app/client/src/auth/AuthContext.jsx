import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi } from "../api/index.js";

const AuthContext = createContext(null);

/** Текущий пользователь: загружается из GET /api/auth/me при старте и обновляется по refresh(). */
export function AuthProvider({ children }) {
  // undefined — ещё не знаем, null — гость.
  const [user, setUser] = useState(undefined);

  const refresh = useCallback(async () => {
    try {
      const { user } = await authApi.me();
      setUser(user);
    } catch (e) {
      // Сервер недоступен: при первой загрузке считаем пользователя гостем, иначе оставляем как было.
      setUser((u) => (u === undefined || e.status === 401 ? null : u));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({
      user,
      ready: user !== undefined,
      isAdmin: user?.role === "admin",
      refresh,
      setUser,
      login: async (login, password) => setUser(await authApi.login(login, password)),
      register: async (username, email, password) => setUser(await authApi.register(username, email, password)),
      logout: async () => {
        try {
          await authApi.logout();
        } finally {
          setUser(null);
        }
      },
    }),
    [user, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
